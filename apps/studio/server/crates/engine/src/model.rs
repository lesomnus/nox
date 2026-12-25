use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Map, Value as Json};

use crate::catalog::Catalog;
use crate::print::{is_control, is_space};

/// What the editor shows about a source file. Matches `Model` in `tooling/catalog/index.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Model {
    pub revision: String,
    pub layers: Vec<Layer>,
    pub file: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    /// Valid for one revision only. See [`crate::apply_batch`].
    pub id: String,
    pub name: String,
    pub container: bool,
    pub line: usize,
    /// Position in the source in UTF-16 units, as JavaScript counts. `opening` starts at `start`.
    pub start: usize,
    pub end: usize,
    pub depth: usize,
    /// Place among the JSX elements of the element around it. Absent when code decides where the
    /// element appears, so it cannot be moved or removed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    pub opening: String,
    pub fields: Vec<Property>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reorder_group: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Property {
    /// The kind and constraints from the catalog, such as `kind`, `options` and `min`.
    #[serde(flatten)]
    pub spec: Map<String, Json>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Boolean(bool),
    #[serde(serialize_with = "serialize_number")]
    Number(f64),
    Text(String),
}

/// JavaScript has one number type, so 8.0 is written as 8.
fn serialize_number<S: Serializer>(value: &f64, serializer: S) -> Result<S::Ok, S::Error> {
    const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
    if value.fract() == 0.0 && value.abs() <= MAX_SAFE_INTEGER {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

/// Matches `Command` in `tooling/catalog/index.ts`. A present revision must match the source.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Command {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(flatten)]
    pub action: Action,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Action {
    Set {
        id: String,
        name: String,
        value: Value,
    },
    /// Returns a property to its default.
    Unset {
        id: String,
        name: String,
    },
    /// `name` is a component or the id of a palette item. `index` counts the JSX elements directly
    /// inside the container before the edit, and means the end when omitted.
    Insert {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
    },
    Move {
        id: String,
        to: String,
    },
    Reparent {
        id: String,
        parent: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
    },
    /// Puts a new container around an element, or around it and its siblings up to `to`.
    Wrap {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<String>,
    },
    /// Removes a container and keeps what is inside.
    Unwrap {
        id: String,
    },
    /// Turns a container into another one, with the properties both of them have.
    Retag {
        id: String,
        name: String,
    },
    /// Inserts elements written as JSX. They can only be catalog components, under their own
    /// names, with literal properties.
    Paste {
        id: String,
        source: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
    },
    Duplicate {
        id: String,
    },
    Remove {
        id: String,
    },
    /// All of the commands or none. Their IDs refer to the source before the batch.
    Batch {
        commands: Vec<Command>,
    },
    /// History belongs to the caller. The engine refuses it.
    Undo,
    Redo,
}

impl From<Action> for Command {
    fn from(action: Action) -> Self {
        Self {
            revision: None,
            action,
        }
    }
}

/// Where a node of the original source ended up. `to` is null when it no longer exists.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeRemap {
    pub from: String,
    pub to: Option<String>,
}

impl Property {
    pub fn kind(&self) -> &str {
        self.spec.get("kind").and_then(Json::as_str).unwrap_or("")
    }

    pub(crate) fn has(&self, flag: &str) -> bool {
        self.spec.get(flag).and_then(Json::as_bool).unwrap_or(false)
    }

    fn lists(&self, key: &str, text: &str) -> bool {
        self.spec
            .get(key)
            .and_then(Json::as_array)
            .is_some_and(|values| values.iter().any(|v| v.as_str() == Some(text)))
    }

    /// Whether the property takes a literal. The TypeScript engine has the same rules.
    pub(crate) fn accepts(&self, value: &Value, catalog: &Catalog) -> bool {
        let kind = self.kind();
        match value {
            Value::Boolean(_) => kind == "boolean",
            Value::Text(text) => match kind {
                "text" => text.encode_utf16().count() <= 512,
                "boolean" | "breakpoints" => false,
                _ => {
                    let tokens = self.spec.get("tokens").and_then(Json::as_str);
                    (kind == "choice" && self.lists("options", text))
                        || self.lists("keywords", text)
                        || tokens.is_some_and(|kind| catalog.has_token(kind, text))
                        || (kind == "space" && catalog.spacing.contains_key(text))
                        || (self.has("css") && is_css(text, kind == "color"))
                }
            },
            Value::Number(number) => {
                let min = self.spec.get("min").and_then(Json::as_f64);
                matches!(kind, "number" | "space")
                    && number.is_finite()
                    && (self.has("signed") || *number >= min.unwrap_or(0.0))
                    && (min.is_none() || number.fract() == 0.0)
            }
        }
    }
}

const CSS_WORDS: [&str; 8] = [
    "auto",
    "none",
    "min-content",
    "max-content",
    "fit-content",
    "inherit",
    "initial",
    "unset",
];

const UNITS: &str = "px rem em ch ex lh rlh vw vh vi vb vmin vmax svw svh lvw lvh dvw dvh cqw cqh cqi cqb fr pt pc in cm mm";

/// Text that could be one CSS value. A single word such as `medium` or `2xl` is usually a
/// mistyped token, so only color names, common sizes and known units pass.
fn is_css(text: &str, color: bool) -> bool {
    let unsafe_char = |c: char| is_control(c) || matches!(c, ';' | '{' | '}' | '<' | '>' | '\\');
    let word = text.chars().all(|c| c.is_ascii_alphabetic() || c == '-');
    !text.is_empty()
        && !text.starts_with(is_space)
        && !text.ends_with(is_space)
        && text.encode_utf16().count() <= 256
        && !text.contains(unsafe_char)
        && number_suffix(text).is_none_or(|unit| {
            // A length without a unit is a number, not text.
            !unit.is_empty()
                && (!unit.chars().all(|c| c.is_ascii_alphabetic())
                    || UNITS.split(' ').any(|u| u == unit))
        })
        && (color || !word || CSS_WORDS.contains(&text))
}

/// What follows a decimal number at the start of the text.
fn number_suffix(text: &str) -> Option<&str> {
    let unsigned = text.strip_prefix(['+', '-']).unwrap_or(text);
    let digits = |s: &str| s.len() - s.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let whole = digits(unsigned);
    let mut rest = &unsigned[whole..];
    if let Some(fraction) = rest.strip_prefix('.') {
        let length = digits(fraction);
        if whole + length == 0 {
            return None;
        }
        rest = &fraction[length..];
    } else if whole == 0 {
        return None;
    }
    Some(rest)
}
