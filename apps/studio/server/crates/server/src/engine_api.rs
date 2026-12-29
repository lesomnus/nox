//! The boundary between the server and the TSX edit engine.
//!
//! Models and values are the types of the engine crate, whose JSON matches `Model`, `Layer`,
//! `Property` and `Command` in `tooling/catalog/index.ts`. The server never looks inside TSX
//! itself. See `tsx.rs` for the engine the binary uses.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;

use serde::{Deserialize, Deserializer, Serialize, de::Error};

pub use nox_studio_engine::{
    Action, Allow, ByteRange, Capability, ChangeSummary, CodeAction, Command, EditCommand, Edited,
    Extraction, Layer, LayerScope, Load, Merge, Model, NodeRemap, Outline, Property, RangeHandle,
    RangeKind, Reach, Scope, Shown, Target as ScopeTarget, Value as Scalar, is_sheet, package_of,
};

use crate::error::{Code, Failure, Outcome};

/// The design commands inside an action, which is one unless it is a batch.
pub fn leaves(action: &Action) -> Vec<&Action> {
    match action {
        Action::Batch { commands } => commands.iter().flat_map(|c| leaves(&c.action)).collect(),
        action => vec![action],
    }
}

/// Reads an edit. History is an operation of the server, so a task that contains `undo` or
/// `redo` is malformed, and so is a revision inside a batch, since the edit around it has one.
pub(crate) fn edit<'de, D: Deserializer<'de>>(deserializer: D) -> Result<EditCommand, D::Error> {
    fn check(action: &Action) -> Result<(), &'static str> {
        match action {
            Action::Undo | Action::Redo => Err("History is not an edit."),
            Action::Batch { commands } if commands.is_empty() => Err("A batch needs a command."),
            Action::Batch { commands } => commands.iter().try_for_each(|c| {
                if c.revision.is_some() {
                    return Err("Only the edit around a batch has a revision.");
                }
                check(&c.action)
            }),
            _ => Ok(()),
        }
    }
    let command = EditCommand::deserialize(deserializer)?;
    if let EditCommand::Design(command) = &command {
        check(&command.action).map_err(D::Error::custom)?;
    }
    Ok(command)
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{message}")]
pub struct EditError {
    /// Stable, for programs. The TSX engine's codes are listed in PROTOCOL.md.
    pub code: &'static str,
    pub message: String,
}

impl EditError {
    pub fn new(message: impl Into<String>) -> Self {
        Self::with_code("refused", message)
    }

    pub fn with_code(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

/// A batch failure names the command that could not be applied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchError {
    pub index: usize,
    pub error: EditError,
}

/// A problem at a place in a source.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Diagnostic {
    pub message: String,
    /// Starts at 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    /// Starts at 1 and counts UTF-16 units, like editors do.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
}

pub trait Engine: Send + Sync {
    fn inspect(&self, source: &str, file: &str) -> Model;

    /// The same engine for another catalog, which is JSON.
    fn with_catalog(&self, _catalog: &str) -> Result<Arc<dyn Engine>, String> {
        Err("This engine has no catalog.".into())
    }

    /// The same engine for a file that uses components whose files are different from what the types
    /// of the app were read from. Nothing if there are none. `load` is the one of `circle`.
    fn beside(&self, _source: &str, _file: &str, _load: Load) -> Option<Arc<dyn Engine>> {
        None
    }

    /// What the components that a file exports take, as a text to compare.
    fn shape(&self, _source: &str, _file: &str) -> String {
        String::new()
    }

    /// Applies all commands or none. Node IDs and range handles refer to `source`, the text
    /// before the first command. An engine that cannot follow nodes across its own edits has to
    /// refuse, and so does one that cannot tell whether a change is inside the scope.
    fn edit(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        commands: &[EditCommand],
    ) -> Result<Edited, BatchError>;

    /// The source of a file for the component that an `extract` with a module is about.
    fn extract(
        &self,
        _source: &str,
        _file: &str,
        _name: &str,
        _range: (&str, Option<&str>),
        _module: Option<&str>,
        _scope: Option<LayerScope>,
    ) -> Result<String, EditError> {
        Err(EditError::new("This engine makes no components."))
    }

    /// The source before an extraction with what the new file has `now` instead of what was `made`,
    /// if that has a place there.
    fn bring_back(
        &self,
        _of: &Extraction,
        (_made, _now): (&str, &str),
        _merge: Merge,
    ) -> Option<String> {
        None
    }

    /// Why an edit of `file` lets a component render itself without end, if it does. `load` reads
    /// the file of a module such as `/src/card`, with its path. `code` is not limited to design.
    fn circle(
        &self,
        _file: &str,
        _versions: (&str, &str),
        _code: bool,
        _load: Load,
    ) -> Option<String> {
        None
    }

    /// The declarations of a file and their parts.
    fn outline(&self, source: &str, file: &str) -> Outline {
        let revision = crate::workspace::revision(source);
        Outline {
            file: file.to_owned(),
            revision,
            symbols: Vec::new(),
        }
    }

    /// The ranges the scope lets a task replace as text.
    fn ranges(&self, _source: &str, _scope: &Scope) -> Result<Vec<RangeHandle>, EditError> {
        Ok(Vec::new())
    }

    /// What differs between two versions, or nothing if one of them cannot be read.
    fn summarize(&self, _before: &str, _after: &str, _file: &str) -> Option<ChangeSummary> {
        None
    }

    /// What a version of a file can reach that the one before could not, such as another computer.
    fn capabilities(&self, _before: &str, _after: &str, _file: &str) -> Vec<Capability> {
        Vec::new()
    }

    /// The source as the development server should run it, with whatever marks the editor needs
    /// to find its nodes again. It is never written to disk.
    fn preview(&self, source: &str, _file: &str) -> String {
        source.to_owned()
    }

    /// The syntax errors of a source. A source without any can be edited and previewed.
    fn diagnose(&self, _source: &str, _file: &str) -> Vec<Diagnostic> {
        Vec::new()
    }
}

/// A panicking engine fails the one request instead of poisoning the server.
pub(crate) fn guarded<T>(call: impl FnOnce() -> T) -> Outcome<T> {
    catch_unwind(AssertUnwindSafe(call)).map_err(|_| {
        Failure::new(
            Code::EngineFailed,
            "The edit engine failed on this document.",
        )
    })
}
