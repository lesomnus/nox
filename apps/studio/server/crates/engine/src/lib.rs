//! Reads and edits Nox components in TSX.
//!
//! The TSX file is the only source of truth, so an edit changes nothing but the characters it has to.
//! `apps/studio/src/source` implements the same behavior in TypeScript. Both satisfy
//! `apps/studio/fixtures/engine/cases.json`.

mod attribute;
mod catalog;
mod circle;
mod classes;
mod code;
mod content;
mod css;
mod defaults;
mod document;
mod edit;
mod error;
mod expose;
mod extract;
mod ids;
mod imports;
mod literal;
mod locals;
mod model;
mod nesting;
mod parse;
mod print;
mod project;
mod prop_name;
mod reach;
mod root;
mod scope;
mod sheet;
mod snippet;
mod style;
mod text;
mod tidy;
mod types;
mod values;

use std::borrow::Cow;
use std::sync::LazyLock;

pub use catalog::{Catalog, CatalogError, Component, Field, Kind, Preset, Spec};
pub use circle::Load;
pub use code::{
    Allow, BatchError, ByteRange, ChangeKind, ChangeSummary, CodeAction, CodeCommand, CodeError,
    EditCommand, Edited, Extraction, ImportRef, Merge, Outline, RangeHandle, RangeKind, Scope,
    Symbol, SymbolChange, SymbolKind, Target, Turn, edit_batch, edit_code, outline, ranges,
    replace, summarize,
};
pub use css::Syntax;
pub use document::revision;
pub use error::EditError;
pub use model::{
    Action, Command, Declared, Definition, Layer, LayerScope, ListChange, Members, Model,
    NodeRemap, Part, Placement, Problem, Property, Step, Value,
};
pub use project::{Project, ProjectComponent};
pub use reach::{Capability, Reach, Unclear, capabilities, package_of};
pub use sheet::{is_broken as is_broken_sheet, is_sheet};
pub use style::{Format, Formats};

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

    /// The same engine for a file whose neighbours are `files`, which are not on disk yet. Their
    /// components have properties that the types of the app do not know. Nothing if they export none.
    pub fn with_drafts<'f>(
        &self,
        files: impl IntoIterator<Item = (&'f str, &'f str)>,
    ) -> Option<Self> {
        let files = files.into_iter().filter(|(file, _)| !sheet::is_sheet(file));
        let drafts: Vec<_> = files
            .flat_map(|(file, source)| self.document(source, file).drafted())
            .collect();
        if drafts.is_empty() {
            return None;
        }
        let mut next = self.clone();
        next.catalog.project.drafts = drafts;
        Some(next)
    }

    fn document<'a>(&'a self, source: impl Into<Cow<'a, str>>, file: &str) -> Document<'a> {
        Document::new(source, file, &self.catalog)
    }

    /// See [`inspect`].
    pub fn inspect(&self, source: &str, file: &str) -> Model {
        if sheet::is_sheet(file) {
            return sheet::inspect(source, file, &self.catalog);
        }
        self.document(source, file).model
    }

    /// See [`preview`].
    pub fn preview(&self, source: &str, file: &str) -> String {
        if sheet::is_sheet(file) {
            return source.into();
        }
        self.document(source, file).preview()
    }

    /// See [`apply`].
    pub fn apply(&self, source: &str, file: &str, command: &Command) -> Result<String, EditError> {
        self.apply_batch(source, file, std::slice::from_ref(command))
            .map(|(source, _)| source)
    }

    /// See [`apply_batch`].
    pub fn apply_batch(
        &self,
        source: &str,
        file: &str,
        commands: &[Command],
    ) -> Result<(String, Vec<NodeRemap>), EditError> {
        if sheet::is_sheet(file) {
            let mut steps = Vec::new();
            flatten(commands, &revision(source), &mut steps)?;
            let steps: Vec<_> = steps.into_iter().map(|step| (0, step)).collect();
            return sheet::edit(source, &steps, &self.catalog).map_err(|(_, error)| error);
        }
        let mut document = self.document(source, file);
        let mut steps = Vec::new();
        flatten(commands, &document.model.revision, &mut steps)?;
        document.check_syntax()?;
        let mut tracker = Tracker::new(&document.model);
        let mut dropped = Vec::new();
        // The same for anything that is imported, as other files have their own.
        let mut left: Vec<String> = Vec::new();
        for action in steps {
            let (edited, after) = document.perform_with_next(&tracker.translate(action)?)?;
            let Some(after) = after else {
                // Two equal siblings can still have changed places.
                tracker.follow(document.remap(&edited, &document));
                continue;
            };
            tracker.follow(document.remap(&edited, &after));
            dropped.extend(document.dropped(&after));
            left.extend(document.orphans(action, &after));
            document = after;
        }
        for name in left {
            if let Some(source) = document.without_name(&name) {
                document = self.document(source, file);
            }
        }
        // The steps together decide what is used, so that a layer can leave and come back.
        for name in dropped {
            if let Some(source) = document.without_import(&name) {
                document = self.document(source, file);
            }
        }
        Ok((document.source().into(), tracker.finish()))
    }
}

impl Engine {
    /// The source of a new file with the component that an `extract` with a module is about.
    pub fn extract_file(
        &self,
        source: &str,
        file: &str,
        name: &str,
        (id, to): (&str, Option<&str>),
        module: Option<&str>,
        scope: Option<LayerScope>,
    ) -> Result<String, EditError> {
        let document = self.document(source, file);
        document.extract_file(id, name, to.unwrap_or(id), module, scope)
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

/// The source with a `data-nox-node` attribute on every component of the catalog and a
/// `data-nox-instance` attribute on the others.
/// Only for the development server. Never write it to disk.
pub fn preview(source: &str, file: &str) -> String {
    DEFAULT.preview(source, file)
}

/// Applies one command, which may be a batch.
pub fn apply(source: &str, command: &Command) -> Result<String, EditError> {
    DEFAULT.apply(source, "", command)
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
    DEFAULT.apply_batch(source, "", commands)
}
