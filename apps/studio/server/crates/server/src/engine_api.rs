//! The boundary between the server and the TSX edit engine.
//!
//! Models and values are the types of the engine crate, whose JSON matches `Model`, `Layer`,
//! `Property` and `Command` in `tooling/catalog/index.ts`. The server never looks inside TSX
//! itself. See `tsx.rs` for the engine the binary uses.

use std::panic::{AssertUnwindSafe, catch_unwind};

use serde::{Deserialize, Deserializer, Serialize, de::Error};

/// One catalog edit. Node `id`s are the ones `inspect` assigned to the source being edited.
pub use nox_studio_engine::Action as DesignCommand;
pub use nox_studio_engine::{Command, Layer, Model, NodeRemap, Property, Value as Scalar};

use crate::error::{Code, Failure, Outcome};

/// The commands inside a command, which is one unless it is a batch.
pub fn leaves(command: &DesignCommand) -> Vec<&DesignCommand> {
    match command {
        DesignCommand::Batch { commands } => {
            commands.iter().flat_map(|c| leaves(&c.action)).collect()
        }
        command => vec![command],
    }
}

/// Reads an edit. History is an operation of the server, so a task that contains `undo` or
/// `redo` is malformed, and so is a revision inside a batch, since the edit around it has one.
pub(crate) fn edit<'de, D: Deserializer<'de>>(deserializer: D) -> Result<DesignCommand, D::Error> {
    fn check(command: &DesignCommand) -> Result<(), &'static str> {
        match command {
            DesignCommand::Undo | DesignCommand::Redo => Err("History is not an edit."),
            DesignCommand::Batch { commands } if commands.is_empty() => {
                Err("A batch needs a command.")
            }
            DesignCommand::Batch { commands } => commands.iter().try_for_each(|c| {
                if c.revision.is_some() {
                    return Err("Only the edit around a batch has a revision.");
                }
                check(&c.action)
            }),
            _ => Ok(()),
        }
    }
    let command = DesignCommand::deserialize(deserializer)?;
    check(&command).map_err(D::Error::custom)?;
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

/// The result of a batch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch {
    pub source: String,
    /// What each node of the source before the batch is called afterwards.
    pub nodes: Vec<NodeRemap>,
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

    fn apply(&self, source: &str, command: &DesignCommand) -> Result<String, EditError>;

    /// Applies commands whose node ids ALL refer to `source`, the text before the first command.
    ///
    /// `insert` and `move` renumber nodes, so an engine that can follow nodes across its own
    /// edits must override this. The default refuses every command after a renumbering one
    /// instead of risking an edit to the wrong node.
    fn apply_batch(&self, source: &str, commands: &[DesignCommand]) -> Result<Batch, BatchError> {
        let mut text = source.to_owned();
        let mut renumbered = false;
        for (index, command) in commands.iter().enumerate() {
            let result = if renumbered {
                Err(EditError::new(
                    "This engine cannot follow nodes after an insert or move in the same batch.",
                ))
            } else {
                self.apply(&text, command)
            };
            text = result.map_err(|error| BatchError { index, error })?;
            renumbered |= !matches!(
                command,
                DesignCommand::Set { .. } | DesignCommand::Unset { .. }
            );
        }
        Ok(Batch {
            source: text,
            nodes: Vec::new(),
        })
    }

    /// Names the top-level components (functions) a command would change, so that a task limited
    /// to some components can be enforced. The default refuses: a limit that cannot be checked
    /// must not be treated as satisfied.
    fn components(
        &self,
        _source: &str,
        _command: &DesignCommand,
    ) -> Result<Vec<String>, EditError> {
        Err(EditError::new(
            "This engine cannot tell which component a command changes.",
        ))
    }

    /// The source as the development server should run it, with whatever marks the editor needs
    /// to find its nodes again. It is never written to disk.
    fn preview(&self, source: &str, _file: &str) -> String {
        source.to_owned()
    }

    /// The syntax errors of a source. A source without any can be edited and previewed.
    fn diagnose(&self, _source: &str) -> Vec<Diagnostic> {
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
