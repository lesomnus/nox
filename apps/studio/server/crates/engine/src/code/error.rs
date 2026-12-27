use std::fmt;

use crate::error::EditError;

/// Why a code or source edit was refused. [`CodeError::code`] is stable.
///
/// Shares the codes of [`EditError`] where the reason is the same.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CodeError {
    /// A reason the design commands have as well, such as an unknown node.
    Edit(EditError),
    /// The text is not exactly one node of the expected kind.
    InvalidSnippet(&'static str),
    /// The file would no longer parse.
    InvalidResult,
    /// Code outside the edited range would be read differently.
    BoundaryEscape,
    OutOfScope(String),
    OperationDenied(&'static str),
    ImportDenied(String),
    UnknownSymbol(String),
    AmbiguousSymbol(String),
    UnsupportedTarget(&'static str),
    StillReferenced(String),
    NameConflict(String),
    InvalidName(String),
    InvalidIndex,
    MissingImport(String),
    /// A component would be declared inside another one.
    NestedComponent(String),
    /// A component of Nox does not take this attribute, and what it takes instead.
    UnknownAttribute {
        component: String,
        name: String,
        instead: String,
    },
    /// JSX names something that the file neither declares nor imports. With what could be meant.
    UnknownComponent {
        name: String,
        instead: String,
    },
    /// The handle was issued for other content.
    StaleRange,
    /// No range with this handle was issued for this source and scope.
    UnknownRange,
    /// Too long or nested too deeply to parse safely.
    TooComplex,
}

impl CodeError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Edit(error) => error.code(),
            Self::InvalidSnippet(_) => "invalid_snippet",
            Self::InvalidResult => "invalid_result",
            Self::BoundaryEscape => "boundary_escape",
            Self::OutOfScope(_) => "out_of_scope",
            Self::OperationDenied(_) => "operation_denied",
            Self::ImportDenied(_) => "import_denied",
            Self::UnknownSymbol(_) => "unknown_symbol",
            Self::AmbiguousSymbol(_) => "ambiguous_symbol",
            Self::UnsupportedTarget(_) => "unsupported_target",
            Self::StillReferenced(_) => "still_referenced",
            Self::NameConflict(_) => "name_conflict",
            Self::InvalidName(_) => "invalid_name",
            Self::InvalidIndex => "invalid_index",
            Self::MissingImport(_) => "missing_import",
            Self::NestedComponent(_) => "nested_component",
            Self::UnknownAttribute { .. } => "unknown_attribute",
            Self::UnknownComponent { .. } => "unknown_component",
            Self::StaleRange => "stale_range",
            Self::UnknownRange => "unknown_range",
            Self::TooComplex => "too_complex",
        }
    }
}

impl fmt::Display for CodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Edit(error) => error.fmt(f),
            Self::InvalidSnippet(expected) => write!(f, "The code must be exactly {expected}."),
            Self::InvalidResult => f.write_str("The file would have a syntax error."),
            Self::BoundaryEscape => {
                f.write_str("The edit would change how the code around it is read.")
            }
            Self::OutOfScope(name) => write!(f, "This task may not change {name}."),
            Self::OperationDenied(kind) => write!(f, "This task may not change {kind}."),
            Self::ImportDenied(module) if module.is_empty() => {
                f.write_str("This task may not load modules by a computed name.")
            }
            Self::ImportDenied(module) => {
                write!(f, "This task may not change what is loaded from {module}.")
            }
            Self::UnknownSymbol(name) => write!(f, "There is no {name} in this file."),
            Self::AmbiguousSymbol(name) => write!(f, "{name} exists more than once."),
            Self::UnsupportedTarget(reason) => f.write_str(reason),
            Self::StillReferenced(name) => write!(f, "{name} is still used."),
            Self::NameConflict(name) => {
                write!(f, "{name} already means something else in this file.")
            }
            Self::InvalidName(name) => write!(f, "{name:?} cannot be used as a name here."),
            Self::InvalidIndex => f.write_str("There is no such position among the children."),
            Self::MissingImport(name) => write!(f, "Import {name} first."),
            Self::NestedComponent(name) => write!(
                f,
                "{name} would be a component declared inside another one, which is created anew on every render and loses its state. Make a component of elements that are on the screen with `extract`."
            ),
            Self::UnknownAttribute {
                component,
                name,
                instead,
            } => write!(f, "{component} has no property `{name}`. {instead}"),
            Self::UnknownComponent { name, instead } => {
                write!(f, "Nothing in this file is called {name}.{instead}")
            }
            Self::StaleRange => {
                f.write_str("Source changed. Request the ranges of the latest version.")
            }
            Self::UnknownRange => f.write_str("This range was not issued for this task."),
            Self::TooComplex => f.write_str("The code is too long or nested too deeply."),
        }
    }
}

impl std::error::Error for CodeError {}

impl From<EditError> for CodeError {
    fn from(error: EditError) -> Self {
        Self::Edit(error)
    }
}

/// A refused batch names the command that could not be applied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchError {
    pub index: usize,
    pub error: CodeError,
}

impl fmt::Display for BatchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Command {}: {}", self.index, self.error)
    }
}

impl std::error::Error for BatchError {}
