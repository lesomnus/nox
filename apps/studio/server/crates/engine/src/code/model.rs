//! The JSON shapes of the Code and Source API. `CODE_API.md` describes them.

use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value as Json;

use crate::model::{Command, Model, NodeRemap};

/// Byte offsets into the UTF-8 source, not UTF-16 units as in JavaScript.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ByteRange {
    pub start: usize,
    pub end: usize,
}

impl From<crate::parse::Range> for ByteRange {
    fn from(range: crate::parse::Range) -> Self {
        Self {
            start: range.start,
            end: range.end,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Outline {
    pub file: String,
    pub revision: String,
    pub symbols: Vec<Symbol>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SymbolKind {
    /// A function whose name starts with a capital letter, or a default export without a name.
    Component,
    Function,
    Class,
    Constant,
    /// `let` and `var`.
    Variable,
    /// `type`, `interface` and `enum`.
    Type,
    Import,
    Export,
    /// Inside a component: `useState` and `useReducer`.
    State,
    /// Inside a component: any other hook.
    Hook,
    /// Inside a component: a function, also one in `useCallback`.
    Handler,
    /// Inside a component: a returned expression with JSX.
    Jsx,
    Statement,
}

/// What an event does to a state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Turn {
    On,
    Off,
    /// To the opposite of what it is.
    Toggle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Symbol {
    /// `ProfileCard`, `ProfileCard.toggleFollow`, `ProfileCard.jsx` or `import:react`.
    /// Equal names get `#1`, `#2` and so on.
    pub name: String,
    pub kind: SymbolKind,
    /// The whole statement, including `export`.
    pub range: ByteRange,
    /// Every name the declaration binds, if that says more than `name`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bindings: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub imports: Vec<ImportRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Symbol>,
}

/// One name a file takes from a module.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRef {
    /// Empty if the module is chosen at runtime.
    pub module: String,
    /// The exported name, `default`, `*`, or how the module is loaded: `(side effect)`,
    /// `import()`, `import.meta.glob()`, `require()` or `(re-export)`.
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub type_only: bool,
}

/// What a task may touch. The default allows nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scope {
    #[serde(default)]
    pub targets: Vec<Target>,
    #[serde(default)]
    pub allow: Allow,
    /// Modules whose imports may change, by exact specifier. `*` allows every module.
    #[serde(default)]
    pub imports: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Target {
    /// Every declaration.
    File,
    /// One top-level declaration with everything inside.
    Component(String),
    /// A top-level function, or a handler such as `ProfileCard.toggleFollow`.
    Function(String),
    /// Only the JSX of a component.
    Jsx(String),
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Allow {
    /// Elements, attributes and the expressions inside of them.
    #[serde(default)]
    pub jsx: bool,
    /// Everything else in a declaration.
    #[serde(default)]
    pub logic: bool,
}

/// A code edit. A present revision must match the source, as in [`Command`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodeCommand {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(flatten)]
    pub action: CodeAction,
}

impl From<CodeAction> for CodeCommand {
    fn from(action: CodeAction) -> Self {
        Self {
            revision: None,
            action,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum CodeAction {
    /// Replaces a declaration with one of the same name and nature. `export` stays.
    ReplaceDeclaration { symbol: String, code: String },
    /// Replaces the body of a function with a block.
    ReplaceBody { symbol: String, code: String },
    /// Without a component, it goes to the top level of the file.
    AddFunction {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        component: Option<String>,
        code: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<String>,
    },
    AddState {
        component: String,
        name: String,
        /// `set` and the name when omitted.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        setter: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        value_type: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        init: Option<String>,
    },
    AddConst {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        component: Option<String>,
        code: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<String>,
    },
    /// Removes a declaration inside a component that nothing uses.
    RemoveDeclaration { symbol: String },
    AddImport {
        module: String,
        /// The exported name, `default` or `*`.
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        alias: Option<String>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        type_only: bool,
    },
    /// Removes an import that nothing uses.
    RemoveImport {
        module: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        alias: Option<String>,
    },
    SetAttribute {
        id: String,
        name: String,
        code: String,
    },
    /// Does nothing if the element does not have it.
    RemoveAttribute { id: String, name: String },
    /// Adds a state to the component around an element, which shows and changes a value with it.
    /// Without `init`, it is a state that the component has already.
    ConnectState {
        id: String,
        /// Of the state.
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        init: Option<String>,
        /// The attribute that shows it, such as `checked`.
        value: String,
        /// The attribute that changes it, such as `onChange`.
        event: String,
        /// What the event sets it to. Without it, the event brings the value.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sets: Option<String>,
        /// Where the event has the value, such as `currentTarget.value`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reads: Option<String>,
    },
    /// Renames the state that an attribute of an element shows, and its setter. Does nothing where
    /// that could change what another name means.
    RenameState {
        id: String,
        /// The attribute that shows it, such as `checked`.
        value: String,
        /// The new one, of the state.
        name: String,
    },
    /// Makes an event change a state that is `true` or `false`, or go to an address. Without
    /// either, it does nothing any more.
    ConnectEvent {
        id: String,
        event: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        state: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<Turn>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        href: Option<String>,
    },
    InsertJsx {
        id: String,
        /// Among the children that are not blank text. The end when omitted.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
        code: String,
    },
    /// Puts an element without children around a text, or around some characters of it.
    WrapText {
        id: String,
        /// `content`, or `content.0` and so on for one among elements.
        name: String,
        /// The first character of the text, from 0. The start when omitted.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start: Option<usize>,
        /// After the last one. The end when omitted.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end: Option<usize>,
        code: String,
    },
    /// The Source API: replaces the range with this handle by exactly this text.
    ReplaceRange { range: String, code: String },
    /// Gives a style sheet another text, for a person who takes a rule back. No agent may send it.
    ReplaceSheet { code: String },
}

/// Any command a task can send. Design and code commands have different `type`s.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum EditCommand {
    Design(Command),
    Code(CodeCommand),
}

// An untagged enum would hide which field is wrong.
impl<'de> Deserialize<'de> for EditCommand {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let json = Json::deserialize(deserializer)?;
        let design = matches!(
            json.get("type").and_then(Json::as_str),
            Some(
                "set"
                    | "unset"
                    | "class"
                    | "list"
                    | "renumber"
                    | "rule"
                    | "insert"
                    | "move"
                    | "reparent"
                    | "wrap"
                    | "unwrap"
                    | "retag"
                    | "extract"
                    | "expose"
                    | "paste"
                    | "duplicate"
                    | "remove"
                    | "batch"
                    | "undo"
                    | "redo"
            )
        );
        if design {
            serde_json::from_value(json).map(Self::Design)
        } else {
            serde_json::from_value(json).map(Self::Code)
        }
        .map_err(D::Error::custom)
    }
}

impl From<Command> for EditCommand {
    fn from(command: Command) -> Self {
        Self::Design(command)
    }
}

impl From<CodeCommand> for EditCommand {
    fn from(command: CodeCommand) -> Self {
        Self::Code(command)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RangeKind {
    /// A top-level declaration without `export`.
    Declaration,
    /// A declaration or hook call inside a component.
    Statement,
    /// A function body with its braces, or the expression of an arrow function.
    Body,
    /// A returned expression with JSX.
    Jsx,
    /// One Nox element.
    Element,
    /// An import declaration.
    Import,
}

/// A range the task may replace. Only its `id` is needed to use it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RangeHandle {
    pub id: String,
    pub revision: String,
    pub kind: RangeKind,
    /// The symbol that owns the range.
    pub symbol: String,
    /// The node ID of an `element`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    pub range: ByteRange,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Edited {
    pub source: String,
    /// Where the nodes of the original source went, as in [`crate::apply_batch`].
    pub nodes: Vec<NodeRemap>,
    pub summary: ChangeSummary,
    /// What [`crate::inspect`] and [`crate::preview`] say about `source`, if the edit found it out.
    #[serde(skip)]
    pub shown: Option<Shown>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Shown {
    pub model: Model,
    pub preview: String,
}

/// What an edit did, read from the two versions of the file rather than from the commands.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSummary {
    pub file: String,
    pub symbols_changed: Vec<SymbolChange>,
    pub imports_added: Vec<ImportRef>,
    pub imports_removed: Vec<ImportRef>,
    /// Elements that were added, removed or changed themselves, not counting their ancestors.
    pub jsx_nodes_changed: usize,
    /// Bytes removed plus bytes inserted, summed over the commands.
    pub bytes_changed: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SymbolChange {
    pub name: String,
    pub change: ChangeKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Added,
    Removed,
    Modified,
}
