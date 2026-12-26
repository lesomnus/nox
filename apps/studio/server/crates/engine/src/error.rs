use std::fmt;

use crate::css::Syntax;

/// Why an edit was refused. [`EditError::code`] is stable and shared with the TypeScript engine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EditError {
    Syntax,
    UnknownNode,
    StaleNode,
    StaleRevision,
    UnknownProperty,
    LockedProperty,
    RequiredProperty,
    InvalidValue,
    /// The text is not the CSS that the property takes.
    InvalidCss(Syntax),
    /// A number that no layout can mean.
    OutOfRange,
    /// The property has no such part.
    InvalidPath,
    InvalidIndex,
    InvalidSnippet,
    NotContainer,
    /// Nothing tells what the screen shows.
    NoRoot,
    /// Code decides where the layer appears. With the reason, such as "Inside a condition (line 3)".
    NotChild(String),
    /// Code renders the layer more than once.
    SharedNode(String),
    /// Another element is the value of the property.
    OccupiedSlot,
    OwnDescendant,
    DifferentScope,
    /// With the reason, if it is one of HTML.
    UnavailableComponent(Option<String>),
    NameConflict(String),
    NotSiblings,
    /// No component can have this name, or no import can name this file.
    InvalidName,
    NameTaken(String),
    /// With why a part of a component cannot become one of its own.
    NeedsScope(String),
    UnsupportedCommand,
}

impl EditError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Syntax => "syntax",
            Self::UnknownNode => "unknown_node",
            Self::StaleNode => "stale_node",
            Self::StaleRevision => "stale_revision",
            Self::UnknownProperty => "unknown_property",
            Self::LockedProperty => "locked_property",
            Self::RequiredProperty => "required_property",
            Self::InvalidValue => "invalid_value",
            Self::InvalidCss(_) => "invalid_css",
            Self::OutOfRange => "out_of_range",
            Self::InvalidPath => "invalid_path",
            Self::InvalidIndex => "invalid_index",
            Self::InvalidSnippet => "invalid_snippet",
            Self::NotContainer => "not_container",
            Self::NoRoot => "no_root",
            Self::NotChild(_) => "not_child",
            Self::SharedNode(_) => "shared_node",
            Self::OccupiedSlot => "occupied_slot",
            Self::OwnDescendant => "own_descendant",
            Self::DifferentScope => "different_scope",
            Self::UnavailableComponent(_) => "unavailable_component",
            Self::NameConflict(_) => "name_conflict",
            Self::NotSiblings => "not_siblings",
            Self::InvalidName => "invalid_name",
            Self::NameTaken(_) => "name_taken",
            Self::NeedsScope(_) => "needs_scope",
            Self::UnsupportedCommand => "unsupported_command",
        }
    }
}

impl fmt::Display for EditError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Syntax => "Fix the syntax errors in this file before editing.",
            Self::UnknownNode => "This component no longer exists.",
            Self::StaleNode => "An earlier edit removed this node.",
            Self::StaleRevision => "Source changed. Review the latest version before editing.",
            Self::UnknownProperty | Self::LockedProperty => "This property cannot be changed.",
            Self::InvalidValue => "This value is not allowed for the property.",
            Self::RequiredProperty => "This component needs the property.",
            Self::InvalidIndex => "This position does not exist.",
            Self::InvalidSnippet => {
                "Only Nox components with fixed properties can be pasted."
            }
            Self::NotContainer => "Choose a container.",
            Self::NoRoot => {
                "Studio cannot tell what this screen shows. Return an element from its component in the source."
            }
            Self::InvalidCss(syntax) => syntax.hint(),
            Self::OutOfRange => "Use a number up to 100,000.",
            Self::InvalidPath => "This part of the value does not exist.",
            Self::NotChild(reason) | Self::SharedNode(reason) => {
                return write!(f, "{reason}. Change it in the source.");
            }
            Self::OccupiedSlot => {
                "Something is in this place already. Remove or replace it first."
            }
            Self::OwnDescendant => "A layer cannot be moved into itself.",
            Self::DifferentScope => {
                "This layer may use values that do not exist there. Move it in the source."
            }
            Self::UnavailableComponent(reason) => {
                (reason.as_deref()).unwrap_or("This component cannot be added here.")
            }
            Self::NameConflict(name) => {
                return write!(
                    f,
                    "{name} already means something else in this file. Import it from Nox under an alias first."
                );
            }
            Self::InvalidName => {
                "Start with a capital letter, and use only letters and digits."
            }
            Self::NameTaken(name) => {
                return write!(f, "{name} already means something else in this file.");
            }
            Self::NeedsScope(reason) => reason,
            Self::NotSiblings => "Only direct siblings in a container can be reordered.",
            Self::UnsupportedCommand => "This command does not edit the source.",
        })
    }
}

impl std::error::Error for EditError {}
