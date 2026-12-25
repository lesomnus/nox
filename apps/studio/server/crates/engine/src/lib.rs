//! Reads and edits Nox components in TSX.
//!
//! The TSX file is the only source of truth, so an edit changes nothing but the characters it has to.
//! `apps/studio/src/source` implements the same behavior in TypeScript. Both satisfy
//! `apps/studio/fixtures/engine/cases.json`.

mod catalog;
mod code;
mod document;
mod edit;
mod error;
mod model;
mod parse;
mod print;
mod scope;
mod snippet;

use std::sync::LazyLock;

pub use catalog::{Catalog, CatalogError, Component, Field, Preset};
pub use code::{
    Allow, BatchError, ByteRange, ChangeKind, ChangeSummary, CodeAction, CodeCommand, CodeError,
    EditCommand, Edited, ImportRef, Outline, RangeHandle, RangeKind, Scope, Symbol, SymbolChange,
    SymbolKind, Target, edit_batch, edit_code, outline, ranges, replace, summarize,
};
pub use document::revision;
pub use error::EditError;
pub use model::{Action, Command, Layer, Model, NodeRemap, Property, Value};

use document::{Document, Tracker};

static DEFAULT: LazyLock<Engine> = LazyLock::new(|| Engine::new(Catalog::default()));

/// The engine with a catalog chosen at runtime. The functions of this crate use the bundled one.
#[derive(Debug, Clone)]
pub struct Engine {
    catalog: Catalog,
}

impl Engine {
    pub fn new(catalog: Catalog) -> Self {
        Self { catalog }
    }

    /// See [`inspect`].
    pub fn inspect(&self, source: &str, file: &str) -> Model {
        Document::new(source, file, &self.catalog).model
    }

    /// See [`preview`].
    pub fn preview(&self, source: &str, file: &str) -> String {
        Document::new(source, file, &self.catalog).preview()
    }

    /// See [`apply`].
    pub fn apply(&self, source: &str, command: &Command) -> Result<String, EditError> {
        self.apply_batch(source, std::slice::from_ref(command))
            .map(|(source, _)| source)
    }

    /// See [`apply_batch`].
    pub fn apply_batch(
        &self,
        source: &str,
        commands: &[Command],
    ) -> Result<(String, Vec<NodeRemap>), EditError> {
        let mut code = source.to_string();
        let mut steps = Vec::new();
        let model = {
            let document = Document::new(source, "", &self.catalog);
            let expected = &document.model.revision;
            flatten(commands, expected, &mut steps)?;
            document.check_syntax()?;
            document.model
        };
        let mut tracker = Tracker::new(&model);
        for action in steps {
            let before = Document::new(&code, "", &self.catalog);
            let edited = before.perform(&tracker.translate(action)?)?;
            let after = Document::new(&edited.source, "", &self.catalog);
            tracker.follow(before.remap(&edited, &after));
            code = edited.source;
        }
        Ok((code, tracker.finish()))
    }
}

fn flatten<'a>(
    commands: &'a [Command],
    revision: &str,
    steps: &mut Vec<&'a Action>,
) -> Result<(), EditError> {
    for command in commands {
        if command.revision.as_ref().is_some_and(|r| r != revision) {
            return Err(EditError::StaleRevision);
        }
        match &command.action {
            Action::Batch { commands } => flatten(commands, revision, steps)?,
            Action::Undo | Action::Redo => return Err(EditError::UnsupportedCommand),
            action => steps.push(action),
        }
    }
    Ok(())
}

/// Lists the Nox components of a file. A file with a syntax error has no layers.
pub fn inspect(source: &str, file: &str) -> Model {
    DEFAULT.inspect(source, file)
}

/// The source with a `data-nox-node` attribute on every component and the model as `__nox`.
/// Only for the development server. Never write it to disk.
pub fn preview(source: &str, file: &str) -> String {
    DEFAULT.preview(source, file)
}

/// Applies one command, which may be a batch.
pub fn apply(source: &str, command: &Command) -> Result<String, EditError> {
    DEFAULT.apply(source, command)
}

/// Applies commands in order, or none of them.
///
/// Every command refers to IDs of the original `source`, even after an earlier one moved the node.
/// The result lists each original ID with its new one. IDs in the new source that are not listed
/// belong to inserted nodes.
pub fn apply_batch(
    source: &str,
    commands: &[Command],
) -> Result<(String, Vec<NodeRemap>), EditError> {
    DEFAULT.apply_batch(source, commands)
}
