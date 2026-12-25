//! The boundary between the server and the TSX edit engine.
//!
//! The JSON shapes match `Model`, `Layer`, `Property` and `Command` in
//! `tooling/catalog/index.ts`. The server never looks inside TSX itself.

use std::panic::{AssertUnwindSafe, catch_unwind};

use serde::{Deserialize, Serialize};

use crate::error::{Code, Failure, Outcome};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Scalar {
    Bool(bool),
    Number(serde_json::Number),
    Text(String),
}

/// One catalog edit. Node `id`s are the ones `inspect` assigned to the source being edited.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum DesignCommand {
    Set {
        id: String,
        name: String,
        value: Scalar,
    },
    Insert {
        id: String,
        name: String,
    },
    Move {
        id: String,
        to: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Property {
    pub name: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<serde_json::Number>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Scalar>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    pub id: String,
    pub name: String,
    pub line: u32,
    pub depth: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reorder_group: Option<String>,
    pub container: bool,
    pub opening: String,
    pub fields: Vec<Property>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Model {
    pub revision: String,
    pub layers: Vec<Layer>,
    pub file: String,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct EditError(pub String);

impl EditError {
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

/// A batch failure names the command that could not be applied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchError {
    pub index: usize,
    pub error: EditError,
}

pub trait Engine: Send + Sync {
    fn inspect(&self, source: &str, file: &str) -> Model;

    fn apply(&self, source: &str, command: &DesignCommand) -> Result<String, EditError>;

    /// Applies commands whose node ids ALL refer to `source`, the text before the first command.
    ///
    /// `insert` and `move` renumber nodes, so an engine that can follow nodes across its own
    /// edits must override this. The default refuses every command after a renumbering one
    /// instead of risking an edit to the wrong node.
    fn apply_batch(&self, source: &str, commands: &[DesignCommand]) -> Result<String, BatchError> {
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
            renumbered |= !matches!(command, DesignCommand::Set { .. });
        }
        Ok(text)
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
}

/// Used by the binary until a TSX engine is wired in. Reading works; every edit is refused.
pub struct NoEngine;

impl Engine for NoEngine {
    fn inspect(&self, source: &str, file: &str) -> Model {
        Model {
            revision: crate::workspace::revision(source),
            layers: Vec::new(),
            file: file.to_owned(),
        }
    }

    fn apply(&self, _source: &str, _command: &DesignCommand) -> Result<String, EditError> {
        Err(EditError::new("No TSX edit engine is configured."))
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
