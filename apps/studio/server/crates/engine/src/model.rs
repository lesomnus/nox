use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Map, Value as Json};

use crate::catalog::Catalog;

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
    pub depth: usize,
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
    Insert {
        id: String,
        name: String,
    },
    Move {
        id: String,
        to: String,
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

    pub(crate) fn accepts(&self, value: &Value, catalog: &Catalog) -> bool {
        match (self.kind(), value) {
            ("text", Value::Text(text)) => text.encode_utf16().count() <= 512,
            ("boolean", value) => matches!(value, Value::Boolean(_)),
            ("choice", Value::Text(text)) => self
                .spec
                .get("options")
                .and_then(Json::as_array)
                .is_some_and(|options| options.iter().any(|o| o.as_str() == Some(text))),
            ("space", Value::Text(token)) => catalog.spacing.contains_key(token),
            ("text" | "choice", _) => false,
            (_, Value::Number(number)) => {
                let min = self.spec.get("min").and_then(Json::as_f64);
                number.is_finite()
                    && *number >= min.unwrap_or(0.0)
                    && (min.is_none() || number.fract() == 0.0)
            }
            _ => false,
        }
    }
}
