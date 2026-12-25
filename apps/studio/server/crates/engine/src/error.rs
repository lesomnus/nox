use std::fmt;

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
    InvalidIndex,
    InvalidSnippet,
    NotContainer,
    NotChild,
    SharedNode,
    OwnDescendant,
    DifferentScope,
    UnavailableComponent,
    NameConflict(String),
    MissingImport,
    NotSiblings,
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
            Self::InvalidIndex => "invalid_index",
            Self::InvalidSnippet => "invalid_snippet",
            Self::NotContainer => "not_container",
            Self::NotChild => "not_child",
            Self::SharedNode => "shared_node",
            Self::OwnDescendant => "own_descendant",
            Self::DifferentScope => "different_scope",
            Self::UnavailableComponent => "unavailable_component",
            Self::NameConflict(_) => "name_conflict",
            Self::MissingImport => "missing_import",
            Self::NotSiblings => "not_siblings",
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
            Self::NotChild => "Code decides where this layer appears. Change it in the source.",
            Self::SharedNode => {
                "Code renders this layer more than once. Change it in the source."
            }
            Self::OwnDescendant => "A layer cannot be moved into itself.",
            Self::DifferentScope => {
                "This layer may use values that do not exist there. Move it in the source."
            }
            Self::UnavailableComponent => "This component cannot be added here.",
            Self::NameConflict(name) => {
                return write!(
                    f,
                    "{name} already means something else in this file. Import it from Nox under an alias first."
                );
            }
            Self::MissingImport => "Missing Nox import.",
            Self::NotSiblings => "Only direct siblings in a container can be reordered.",
            Self::UnsupportedCommand => "This command does not edit the source.",
        })
    }
}

impl std::error::Error for EditError {}
