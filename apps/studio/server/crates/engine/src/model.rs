use std::fmt;

use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::catalog::Kind;

fn is_false(flag: &bool) -> bool {
    !flag
}

/// What the editor needs to know about a source file. Matches `WireModel` in
/// `tooling/catalog/model.ts`. Clients add what the source and the catalog already say.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Model {
    /// The version of this format.
    #[serde(default)]
    pub version: u32,
    pub revision: String,
    pub file: String,
    pub layers: Vec<Layer>,
    /// The screen shows nothing yet. Commands can name what it shows `root`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub empty: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub problems: Vec<Problem>,
    /// The components that the file declares, in the order of the source.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub components: Vec<Declared>,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            version: 2,
            revision: String::new(),
            file: String::new(),
            layers: Vec::new(),
            empty: false,
            problems: Vec::new(),
            components: Vec::new(),
        }
    }
}

/// A component that the file declares, whether something in it uses the component or not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Declared {
    pub name: String,
    pub line: usize,
    /// Where its name is. A layer that uses it has the same `definition.start`.
    pub start: usize,
    /// Where its code ends.
    pub end: usize,
    /// Not inside of other code, so it can be shown on its own.
    #[serde(default, skip_serializing_if = "is_false")]
    pub top: bool,
    /// The names other files import it by.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exports: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Problem {
    /// Such as `duplicate_id`.
    pub code: String,
    pub message: String,
    pub line: usize,
    /// The closest layer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    /// Valid for one revision only. See [`crate::apply_batch`]. `n` and a number for components of
    /// the catalog, `h` for an element of HTML and `x` for the others.
    pub id: String,
    /// The catalog name, or the tag for a layer that is not in the catalog.
    pub name: String,
    pub line: usize,
    /// Position in the source in UTF-16 units, as JavaScript counts.
    pub start: usize,
    pub end: usize,
    /// Where the opening tag ends.
    pub opening_end: usize,
    pub depth: usize,
    /// Place among the children of the element around it. A child is an element, or the braces
    /// around code that shows one element or nothing, such as `{open && <Text />}`, which moves
    /// together with its condition. Absent when code decides where the element appears, so it
    /// cannot be moved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    /// The property of the element around it that it is the value of, such as `icon`, if the whole
    /// value shows this one element or nothing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prop: Option<String>,
    /// The code that decides where or when the element appears.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placement: Option<Placement>,
    /// There is no `index`, but `remove` works. It leaves `null` in the branch of a condition.
    #[serde(default, skip_serializing_if = "is_false")]
    pub removable: bool,
    /// What the layer would have if it was not repeated, for commands with its scope.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoped: Option<Scoped>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reorder_group: Option<String>,
    pub container: bool,
    /// The text or the most telling property, cut to 40 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Applies to every property, also to those that `fields` leaves out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
    /// Opts in to editing all copies of a layer that is locked for that reason.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<LayerScope>,
    /// A call such as `.map` renders this element any number of times.
    #[serde(default, skip_serializing_if = "is_false")]
    pub repeated: bool,
    /// An instance of a component of this file, declared at `definition`.
    #[serde(default, skip_serializing_if = "is_false")]
    pub local: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub definition: Option<Definition>,
    /// An instance of a component from `module`, which the catalog does not know.
    #[serde(default, skip_serializing_if = "is_false")]
    pub external: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
    /// The ID of the component if it is one of the app that an editor offers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    /// An element of HTML. Its `name` is the tag.
    #[serde(default, skip_serializing_if = "is_false")]
    pub html: bool,
    /// A part of an `<svg>`. It can be selected, and only the source changes it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub drawing: bool,
    /// Has no element of its own on the screen.
    #[serde(default, skip_serializing_if = "is_false")]
    pub fragment: bool,
    /// Properties that are present in the source. All of them if the catalog does not know the
    /// component.
    pub fields: Vec<Property>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scoped {
    pub scope: LayerScope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prop: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reorder_group: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub container: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub removable: bool,
    /// The commands about its place concern the whole list, since a list has one element per item.
    #[serde(default, skip_serializing_if = "is_false")]
    pub list: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Definition {
    pub line: usize,
    pub start: usize,
}

/// Why code decides where an element appears.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Placement {
    /// Such as `condition`, `repeat` or `component`.
    pub by: String,
    /// Such as "Inside a condition (line 12)".
    pub reason: String,
    pub line: usize,
}

/// Edits that change every copy of an element: one that a call such as `.map` repeats, or one
/// inside a component that the file uses more than once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LayerScope {
    Template,
    Definition,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Property {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    /// Why the property cannot be set: its source, or a reason in words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
    /// Where the source in `locked` is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    /// The property can be set anyway by a command with this scope.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unlock: Option<LayerScope>,
    /// What a static `below`, `columns` or `rows` literal consists of.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parts: Option<Vec<Part>>,
    /// The source of the literal with `parts`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// `parts` has one rule that is written without an array around it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub single: bool,
    /// The place of a text among the children the way `Layer::index` counts them, if it is not the
    /// number in the name. That one counts the spaces between elements as well.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<usize>,
    /// Only for a component that the catalog does not know.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<Kind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub signed: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub slot: bool,
    /// What applies as long as nobody sets it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    /// Something applies then that only running the code tells.
    #[serde(default, skip_serializing_if = "is_false")]
    pub coded: bool,
    /// The property of an element whose type it has, such as `Text.weight` or `button.type`. The
    /// catalog has the rest about it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub like: Option<String>,
}

/// One element of an array literal or one member of an object literal.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Part {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parts: Option<Vec<Part>>,
    /// The source of a part that code computes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
}

impl Part {
    pub(crate) fn has_lock(&self) -> bool {
        self.locked.is_some() || self.parts.iter().flatten().any(Self::has_lock)
    }

    /// The whole value of a part without locks.
    pub(crate) fn whole(&self) -> Option<Value> {
        if self.value.is_some() {
            return self.value.clone();
        }
        let parts = self.parts.as_ref()?;
        Some(if parts.iter().any(|p| p.name.is_some()) {
            let members = parts
                .iter()
                .filter_map(|p| Some((p.name.clone()?, p.whole()?)));
            Value::Record(Members(members.collect()))
        } else {
            Value::List(parts.iter().filter_map(Self::whole).collect())
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Boolean(bool),
    #[serde(serialize_with = "serialize_number")]
    Number(f64),
    Text(String),
    List(Vec<Value>),
    Record(Members),
}

/// The members of an object in the order they are written.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Members(pub Vec<(String, Value)>);

impl Serialize for Members {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.0.len()))?;
        for (name, value) in &self.0 {
            map.serialize_entry(name, value)?;
        }
        map.end()
    }
}

impl<'de> Deserialize<'de> for Members {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Reader;
        impl<'de> Visitor<'de> for Reader {
            type Value = Members;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Members, A::Error> {
                let mut members: Vec<(String, Value)> = Vec::new();
                while let Some((name, value)) = map.next_entry::<String, Value>()? {
                    match members.iter_mut().find(|(n, _)| *n == name) {
                        Some(member) => member.1 = value,
                        None => members.push((name, value)),
                    }
                }
                Ok(Members(members))
            }
        }
        deserializer.deserialize_map(Reader)
    }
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

/// A step from the outside in: an index into an array or the name of a member.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Step {
    Index(usize),
    Name(String),
}

/// Matches `Command` in `tooling/catalog/model.ts`. A present revision must match the source.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Command {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(flatten)]
    pub action: Action,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ListChange {
    Insert,
    Remove,
    /// Puts the item at `index` where the one at `to` is.
    Move,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Action {
    Set {
        id: String,
        name: String,
        value: Value,
        /// A part of an array or object literal.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        path: Vec<Step>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Returns a property to its default, or removes a member of a `below` rule.
    Unset {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        path: Vec<Step>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Adds and removes some classes of an element, whatever else is in its `className` by then. The
    /// added ones take the place of the first removed one that is there, or go to the end.
    Class {
        id: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        add: Vec<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        remove: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Adds or removes a `below` rule or a grid track. `path` leads to a list inside the property,
    /// such as the columns of a rule. Only `insert` has a `value`, and it means the end when it has
    /// no `index`.
    List {
        id: String,
        name: String,
        op: ListChange,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        value: Option<Value>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        path: Vec<Step>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// `name` is a component or the id of a palette item. `index` counts the children of the
    /// container the way `Layer::index` does, before the edit, and means the end when omitted.
    /// `scope` opts in to changing every copy of a layer with that scope.
    Insert {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slot: Option<String>,
    },
    Move {
        id: String,
        to: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    Reparent {
        id: String,
        parent: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slot: Option<String>,
    },
    /// Puts a new container around an element, or around it and its siblings up to `to`. `source`
    /// is that container as JSX, without children, if it should not start like in the palette.
    Wrap {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        source: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Makes an element, or it and its siblings up to `to`, a component with this name. It goes into
    /// the same file, or is imported from `module`, a file next to this one that has it already.
    Extract {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        module: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Makes a value of an element a property of the component around it, called `prop`, which is the
    /// same as long as nobody passes another one. With `children` as both names it is what is inside
    /// of the element.
    Expose {
        id: String,
        name: String,
        #[serde(rename = "as")]
        prop: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Removes a container and keeps what is inside.
    Unwrap {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Turns a container into another one, with the properties both of them have.
    Retag {
        id: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Inserts elements written as JSX. They can only be catalog components, under their own
    /// names, with literal properties.
    Paste {
        id: String,
        source: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slot: Option<String>,
    },
    Duplicate {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    Remove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scope: Option<LayerScope>,
    },
    /// Gives the static IDs of an element that another one has already a new number. References next
    /// to it follow. Solves a `duplicate_id`.
    Renumber {
        id: String,
    },
    /// Only for a style sheet: makes a rule for a class if there is none in this media query, or in
    /// none without `query`. `id` is the class with its dot, such as `.card`, and `query` is what
    /// follows `@media`. With `name` the rule says this value then.
    Rule {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        query: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        value: Option<Value>,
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
