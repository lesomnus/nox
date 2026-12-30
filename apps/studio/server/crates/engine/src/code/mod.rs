//! Edits code, as opposed to catalog properties, inside the scope of a task.
//!
//! Every command becomes one change to the text. The result is parsed again and compared with the
//! original before it is returned, so the checks do not depend on what the command meant to do.
//! They say nothing about whether the code is safe to run. See `CODE_API.md`.

mod access;
mod error;
mod model;
mod outline;
mod plan;
mod restore;
mod snippet;
mod source;
mod syntax;
mod verify;
mod wiring;

pub use error::{BatchError, CodeError};
pub use model::{
    Allow, ByteRange, ChangeKind, ChangeSummary, CodeAction, CodeCommand, EditCommand, Edited,
    ImportRef, Outline, RangeHandle, RangeKind, Scope, Shown, Symbol, SymbolChange, SymbolKind,
    Target, Turn,
};
pub use outline::outline;
pub use restore::{Extraction, Merge};

use std::collections::HashMap;
use std::rc::Rc;

use crate::Engine;
use crate::catalog::nearest;
use crate::document::{Document, Tracker, revision};
use crate::edit::{Change, Edited as Step};
use crate::error::EditError;
use crate::model::{Action, Command, NodeRemap};
use crate::parse::Range;
use crate::root::ROOT;
use crate::sheet;
use crate::style::Style;
use crate::together;
use plan::File;
use syntax::{Syntax, encloses, read};
use verify::Version;

/// Enough for the deepest code that fits in a snippet. Only what is used takes up memory.
const STACK: usize = 256 * 1024 * 1024;

/// Code from an agent can nest deeply enough to exhaust a normal stack, which cannot be caught.
fn with_stack<T: Send>(work: impl FnOnce() -> Result<T, CodeError> + Send) -> Result<T, CodeError> {
    std::thread::scope(|scope| {
        let thread = std::thread::Builder::new().stack_size(STACK);
        match thread.spawn_scoped(scope, work) {
            Ok(thread) => thread
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic)),
            Err(_) => Err(CodeError::TooComplex),
        }
    })
}

impl Engine {
    /// See [`edit_batch`].
    pub fn edit_batch(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        commands: &[EditCommand],
    ) -> Result<Edited, BatchError> {
        if sheet::is_sheet(file) {
            return self.edit_sheet(source, file, scope, commands);
        }
        let mut index = 0;
        let result = with_stack(|| {
            let mut batch = Batch::new(source, file, scope, self)?;
            for (at, command) in commands.iter().enumerate() {
                index = at;
                let is_current = match command {
                    EditCommand::Design(command) => is_current(command, &batch.revision),
                    EditCommand::Code(command) => command
                        .revision
                        .as_ref()
                        .is_none_or(|r| *r == batch.revision),
                };
                if !is_current {
                    return Err(EditError::StaleRevision.into());
                }
            }
            if batch.make_together(commands)? {
                batch.note_names(0);
            } else {
                for (at, command) in commands.iter().enumerate() {
                    index = at;
                    batch.run(command)?;
                    batch.note_names(at);
                }
            }
            if let Err((at, error)) = batch.name_all() {
                index = at;
                return Err(error);
            }
            batch.prune()?;
            Ok(batch.finish(file))
        });
        result.map_err(|error| BatchError { index, error })
    }

    fn edit_sheet(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        commands: &[EditCommand],
    ) -> Result<Edited, BatchError> {
        let revision = revision(source);
        if let [EditCommand::Code(command)] = commands
            && let CodeAction::ReplaceSheet { code } = &command.action
        {
            let refuse = |error: CodeError| BatchError { index: 0, error };
            if command.revision.as_ref().is_some_and(|r| *r != revision) {
                return Err(refuse(EditError::StaleRevision.into()));
            }
            sheet::permit_all(scope).map_err(refuse)?;
            let nodes = sheet::moved(source, code)
                .ok_or(EditError::Syntax)
                .map_err(|e| refuse(e.into()))?;
            let change = difference(source, code);
            let bytes = change.range.len() + change.text.len();
            return Ok(Edited {
                summary: sheet::summarize(source, code, file, bytes),
                nodes,
                shown: None,
                source: code.clone(),
            });
        }
        let mut steps = Vec::new();
        for (index, command) in commands.iter().enumerate() {
            let refuse = |error: CodeError| BatchError { index, error };
            let EditCommand::Design(command) = command else {
                return Err(refuse(EditError::UnsupportedCommand.into()));
            };
            if !is_current(command, &revision) {
                return Err(refuse(EditError::StaleRevision.into()));
            }
            let mut own = Vec::new();
            sheet::flatten(command, &mut own);
            for action in own {
                sheet::permit(scope, source, action).map_err(refuse)?;
                steps.push((index, action));
            }
        }
        let (output, nodes) =
            sheet::edit(source, &steps, &self.catalog).map_err(|(index, error)| BatchError {
                index,
                error: error.into(),
            })?;
        let change = difference(source, &output);
        let bytes = change.range.len() + change.text.len();
        Ok(Edited {
            summary: sheet::summarize(source, &output, file, bytes),
            nodes,
            shown: None,
            source: output,
        })
    }

    /// See [`summarize`].
    pub fn summarize(
        &self,
        before: &str,
        after: &str,
        file: &str,
    ) -> Result<ChangeSummary, CodeError> {
        if sheet::is_sheet(file) {
            if sheet::is_broken(before) || sheet::is_broken(after) {
                return Err(EditError::Syntax.into());
            }
            let change = difference(before, after);
            let bytes = change.range.len() + change.text.len();
            return Ok(sheet::summarize(before, after, file, bytes));
        }
        with_stack(|| {
            let read = |source| read(source).ok_or(EditError::Syntax);
            let (old, new) = (read(before)?, read(after)?);
            let change = difference(before, after);
            let version = |source, syntax| Version {
                source,
                syntax,
                vacant: None,
                made: None,
                lent: false,
            };
            Ok(verify::summary(
                version(before, &old),
                version(after, &new),
                file,
                change.range.len() + change.text.len(),
            ))
        })
    }

    /// See [`edit_code`].
    pub fn edit_code(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        command: &CodeCommand,
    ) -> Result<Edited, CodeError> {
        self.edit_batch(source, file, scope, &[command.clone().into()])
            .map_err(|e| e.error)
    }

    /// See [`ranges`].
    pub fn ranges(&self, source: &str, scope: &Scope) -> Result<Vec<RangeHandle>, CodeError> {
        let syntax = read(source).ok_or(EditError::Syntax)?;
        let nodes = nodes(self, source);
        Ok(source::issue(source, &syntax, &nodes, scope))
    }

    /// See [`replace`].
    pub fn replace(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        handle: &RangeHandle,
        text: &str,
    ) -> Result<Edited, CodeError> {
        let action = CodeAction::ReplaceRange {
            range: handle.id.clone(),
            code: text.into(),
        };
        if handle.revision != revision(source) {
            return Err(CodeError::StaleRange);
        }
        // A handle whose other fields were changed is not one that was issued.
        if !self.ranges(source, scope)?.contains(handle) {
            return Err(CodeError::UnknownRange);
        }
        self.edit_code(source, file, scope, &action.into())
    }
}

/// Applies design and code commands in order, or none of them, and checks each against the scope.
///
/// Node IDs and range handles refer to the original `source`, as in [`crate::apply_batch`].
/// Symbols are looked up by name in the result of the commands so far.
pub fn edit_batch(
    source: &str,
    file: &str,
    scope: &Scope,
    commands: &[EditCommand],
) -> Result<Edited, BatchError> {
    crate::DEFAULT.edit_batch(source, file, scope, commands)
}

/// What changed between two versions of a file, whoever changed it.
pub fn summarize(before: &str, after: &str, file: &str) -> Result<ChangeSummary, CodeError> {
    crate::DEFAULT.summarize(before, after, file)
}

/// Applies one code command.
pub fn edit_code(
    source: &str,
    file: &str,
    scope: &Scope,
    command: &CodeCommand,
) -> Result<Edited, CodeError> {
    crate::DEFAULT.edit_code(source, file, scope, command)
}

/// Lists the ranges of this version that the scope lets a task replace.
pub fn ranges(source: &str, scope: &Scope) -> Result<Vec<RangeHandle>, CodeError> {
    crate::DEFAULT.ranges(source, scope)
}

/// Replaces exactly the range of a handle that [`ranges`] issued for the same source and scope.
pub fn replace(
    source: &str,
    file: &str,
    scope: &Scope,
    handle: &RangeHandle,
    text: &str,
) -> Result<Edited, CodeError> {
    crate::DEFAULT.replace(source, file, scope, handle, text)
}

/// The start of every layer in [`crate::inspect`], which does not tell positions.
fn nodes(engine: &Engine, source: &str) -> Vec<(String, usize)> {
    let document = engine.document(source, "");
    (document.starts().map(|(id, start)| (id.into(), start))).collect()
}

/// Whether a command and everything in it was made for this version.
fn is_current(command: &Command, revision: &str) -> bool {
    command.revision.as_ref().is_none_or(|r| r == revision)
        && match &command.action {
            Action::Batch { commands } => commands.iter().all(|c| is_current(c, revision)),
            _ => true,
        }
}

struct Batch<'a> {
    original: &'a str,
    original_syntax: Syntax,
    revision: String,
    source: String,
    /// What the engine reads in `source`, which takes the most time of all.
    document: Rc<Document<'a>>,
    syntax: Syntax,
    scope: &'a Scope,
    file: &'a str,
    engine: &'a Engine,
    tracker: Tracker,
    /// The changes of each step, to follow the handles of the original source.
    steps: Vec<Vec<Change>>,
    bytes: usize,
    /// Components that a design command took the last use of.
    dropped: Vec<String>,
    /// Anything that is imported and that nothing needs since elements went into another file.
    left: Vec<String>,
    /// What the present code command adds to the top level.
    made: Option<String>,
    /// What JSX names although nothing in the file has the name, and the command that brought it.
    unnamed: Vec<(String, usize)>,
    /// What was so before.
    unknown: Vec<String>,
    /// The engine writes an import of Nox itself, which needs no permission.
    own_import: bool,
}

impl<'a> Batch<'a> {
    fn new(
        source: &'a str,
        file: &'a str,
        scope: &'a Scope,
        engine: &'a Engine,
    ) -> Result<Self, CodeError> {
        let syntax = || read(source).ok_or(EditError::Syntax);
        let document = Rc::new(engine.document(source, file));
        let syntaxes = (syntax()?, syntax()?);
        Ok(Self {
            original: source,
            unknown: unknown_names(source, &syntaxes.0),
            original_syntax: syntaxes.0,
            revision: document.model.revision.clone(),
            source: source.into(),
            syntax: syntaxes.1,
            scope,
            file,
            engine,
            tracker: Tracker::new(&document.model),
            document,
            steps: Vec::new(),
            bytes: 0,
            dropped: Vec::new(),
            left: Vec::new(),
            made: None,
            unnamed: Vec::new(),
            own_import: false,
        })
    }

    /// Later commands can still declare or import what this one uses.
    fn note_names(&mut self, index: usize) {
        for name in unknown_names(&self.source, &self.syntax) {
            let is_noted = self.unnamed.iter().any(|(noted, _)| *noted == name);
            if !is_noted && !self.unknown.contains(&name) {
                self.unnamed.push((name, index));
            }
        }
    }

    /// Imports the components of Nox that code uses. Anything else without a meaning would only
    /// fail once the screen runs.
    fn name_all(&mut self) -> Result<(), (usize, CodeError)> {
        for (name, index) in std::mem::take(&mut self.unnamed) {
            if !unknown_names(&self.source, &self.syntax).contains(&name) {
                continue;
            }
            let catalog = &self.engine.catalog;
            let refused = |error| (index, error);
            if catalog.component(&name).is_none() {
                let instead = self.instead_of(&name);
                return Err(refused(CodeError::UnknownComponent { name, instead }));
            }
            let import = CodeAction::AddImport {
                module: catalog.module.clone(),
                name,
                alias: None,
                type_only: false,
            };
            let style = catalog.format.of(self.file);
            self.own_import = true;
            let done = self.write(&import, Some(style));
            self.own_import = false;
            done.map_err(refused)?;
        }
        Ok(())
    }

    /// What somebody can do who wrote the name of a component that the file does not have.
    fn instead_of(&self, name: &str) -> String {
        let catalog = &self.engine.catalog;
        let project = &catalog.project.components;
        let is_component = |name: &&String| name.starts_with(|c: char| c.is_uppercase());
        let items = self.syntax.items.iter();
        let items = items.filter(|item| item.kind != SymbolKind::Type);
        let own: Vec<_> = items
            .flat_map(|item| &item.names)
            .filter(is_component)
            .map(String::as_str)
            .collect();
        let of_app = project.iter().find(|c| c.component.name == name);
        if let Some(own) = of_app {
            return format!(" Import it from {} first.", own.from);
        }
        let all = (own.iter().copied())
            .chain(catalog.components.iter().map(|c| c.name.as_str()))
            .chain(project.iter().map(|c| c.component.name.as_str()));
        let arrangements: Vec<_> = catalog.arrangements().collect();
        let short = arrangements.iter().map(|(short, _)| short.as_str());
        let near = nearest(name, all.chain(short));
        let mut text = String::new();
        if !near.is_empty() && near != [name] {
            text += &format!(" Did you mean {}?", near.join(" or "));
        }
        let is_component = |near: &str| catalog.components.iter().any(|c| c.name == near);
        for (short, id) in &arrangements {
            if near.first() == Some(&short.as_str()) && !is_component(short) {
                text += &format!(" {short} is an arrangement: use `insert` with {id}.");
            }
        }
        if !own.is_empty() {
            text += &format!(" The file has {}.", own.join(", "));
        }
        text + " Declare or import anything else first."
    }

    fn run(&mut self, command: &EditCommand) -> Result<(), CodeError> {
        match command {
            EditCommand::Design(command) => self.design(command),
            EditCommand::Code(command) => self.code(&command.action),
        }
    }

    /// Makes many changes in one step, if all of them are about one layer each. What is wrong with
    /// one of them shows when they are made one by one.
    fn make_together(&mut self, commands: &[EditCommand]) -> Result<bool, CodeError> {
        let mut actions = Vec::new();
        for command in commands {
            let EditCommand::Design(command) = command else {
                return Ok(false);
            };
            sheet::flatten(command, &mut actions);
        }
        if together::run_of(&actions) < actions.len() {
            return Ok(false);
        }
        let Some(done) = together::make(&self.document, &self.tracker, &actions) else {
            return Ok(false);
        };
        if let Some(next) = done.document {
            let source = next.source().to_owned();
            let syntax = read(&source).ok_or(CodeError::InvalidResult)?;
            let (before, after) = self.versions(&source, &syntax);
            let allowed = verify::permissions(before, after, self.scope, |module| {
                let catalog = &self.engine.catalog;
                module == catalog.module || catalog.project.has_module(self.file, module)
            });
            if allowed.is_err() {
                return Ok(false);
            }
            self.dropped.extend(self.document.dropped(&next));
            self.bytes += done.bytes;
            self.steps.push(vec![difference(&self.source, &source)]);
            self.source = source;
            self.document = Rc::new(next);
            self.syntax = syntax;
        }
        self.tracker = done.tracker;
        Ok(true)
    }

    fn design(&mut self, command: &Command) -> Result<(), CodeError> {
        if let Action::Batch { commands } = &command.action {
            return commands.iter().try_for_each(|command| self.design(command));
        }
        let action = self.tracker.translate(&command.action)?;
        let document = Rc::clone(&self.document);
        let (step, next) = document.perform(&action)?;
        let Some(next) = next else {
            // Two equal siblings can still have changed places.
            self.tracker.follow(document.remap(&step, &document));
            return Ok(());
        };
        let syntax = read(&step.source).ok_or(CodeError::InvalidResult)?;
        let (mut before, mut after) = self.versions(&step.source, &syntax);
        before.vacant = document.vacant(&action);
        if let Action::Extract {
            name, module: None, ..
        } = &action
        {
            after.made = Some(name);
        }
        after.lent = matches!(
            action,
            Action::Extract {
                module: Some(_),
                ..
            }
        );
        // The engine wrote the new property itself, which is all that this command adds to the code
        // of a component. The component still has to be in the scope as a whole.
        let mut scope = self.scope.clone();
        scope.allow.logic |= matches!(action, Action::Expose { .. });
        // The engine wrote this import itself, from the catalog.
        verify::permissions(before, after, &scope, |module| {
            let catalog = &self.engine.catalog;
            let is_new = matches!(&action, Action::Extract { module: Some(new), .. }
                if document.beside(new) == module);
            is_new || module == catalog.module || catalog.project.has_module(self.file, module)
        })?;
        self.tracker.follow(document.remap(&step, &next));
        self.dropped.extend(document.dropped(&next));
        self.left.extend(document.orphans(&action, &next));
        let difference = difference(&self.source, &step.source);
        self.bytes += match action {
            Action::Set { .. }
            | Action::Unset { .. }
            | Action::Class { .. }
            | Action::Move { .. } => difference.range.len() + difference.text.len(),
            // The import and the element, or the old and the new place, are far apart.
            _ => step.bytes(),
        };
        self.steps.push(vec![difference]);
        self.source = step.source;
        self.document = Rc::new(next);
        self.syntax = syntax;
        Ok(())
    }

    /// Takes back the imports of components that the design commands left without a use.
    fn prune(&mut self) -> Result<(), CodeError> {
        let left = std::mem::take(&mut self.left).into_iter();
        let dropped = std::mem::take(&mut self.dropped).into_iter();
        let all = (left.map(|name| (name, true))).chain(dropped.map(|name| (name, false)));
        for (name, any) in all {
            let found = if any {
                self.document.without_name(&name)
            } else {
                self.document.without_import(&name)
            };
            let Some(source) = found else {
                continue;
            };
            let syntax = read(&source).ok_or(CodeError::InvalidResult)?;
            let (before, after) = self.versions(&source, &syntax);
            verify::permissions(before, after, self.scope, |module| {
                any || module == self.engine.catalog.module
            })?;
            let difference = difference(&self.source, &source);
            self.bytes += difference.range.len() + difference.text.len();
            self.steps.push(vec![difference]);
            self.document = Rc::new(self.engine.document(source.clone(), self.file));
            self.source = source;
            self.syntax = syntax;
        }
        Ok(())
    }

    fn code(&mut self, action: &CodeAction) -> Result<(), CodeError> {
        // Some commands stand for several others, each of which is checked by itself.
        if let CodeAction::ConnectState { id, .. } | CodeAction::ConnectEvent { id, .. } = action {
            let node = self.node(id)?;
            let file = File {
                source: &self.source,
                syntax: &self.syntax,
                style: Style::unlimited(),
            };
            let steps = wiring::steps(&file, node, action)?;
            let style = self.engine.catalog.format.of(self.file);
            return (steps.iter()).try_for_each(|step| match self.write(step, Some(style)) {
                // Something else needs the state that the element had.
                Err(CodeError::StillReferenced(_)) => Ok(()),
                done => done,
            });
        }
        if let CodeAction::RenameState { id, value, name } = action {
            let node = self.node(id)?;
            let file = File {
                source: &self.source,
                syntax: &self.syntax,
                style: Style::unlimited(),
            };
            let changes = wiring::renamed(&file, node, value, name)?;
            let elements = self.syntax.elements.iter().map(|e| e.opening);
            let touched = elements
                .filter(|o| changes.iter().any(|c| o.contains(c.range.start)))
                .map(|o| o.start)
                .collect();
            let style = self.engine.catalog.format.of(self.file);
            return self.write_all(changes, touched, None, None, Some(style));
        }
        let style = Some(self.engine.catalog.format.of(self.file));
        self.write(action, style)
    }

    /// With a style, the elements that it writes and touches get the layout of the file.
    fn write(&mut self, action: &CodeAction, style: Option<Style>) -> Result<(), CodeError> {
        let Some(change) = self.plan(action, style.unwrap_or(Style::unlimited()))? else {
            return Ok(());
        };
        if let CodeAction::AddFunction {
            component: None,
            code,
            ..
        }
        | CodeAction::AddConst {
            component: None,
            code,
            ..
        } = action
        {
            // The scope has to have the file, and also what is in the new declaration.
            let new = read(code).unwrap_or_default();
            if !self.scope.allow.logic {
                return Err(CodeError::OperationDenied("logic"));
            }
            if !new.jsx.is_empty() && !self.scope.allow.jsx {
                return Err(CodeError::OperationDenied("JSX"));
            }
            self.made = new.items.into_iter().flat_map(|item| item.names).next();
        }
        let document = Rc::clone(&self.document);
        let mut vacant = None;
        let touched = match action {
            CodeAction::InsertJsx { id, .. } if id == ROOT => {
                let (place, parent) = document.root_place(None)?;
                // A screen that shows nothing gets its first element.
                vacant = parent.is_none().then_some(place.range);
                Vec::from_iter(parent)
            }
            CodeAction::SetAttribute { id, .. }
            | CodeAction::RemoveAttribute { id, .. }
            | CodeAction::WrapText { id, .. }
            | CodeAction::InsertJsx { id, .. } => {
                vec![self.node(id)?]
            }
            // With another length, what is around it can need other lines.
            CodeAction::ReplaceRange { .. } => vec![change.range.start],
            _ => Vec::new(),
        };
        // Whoever replaces the text of other code says how it looks.
        let is_literal = match action {
            CodeAction::ReplaceRange { .. } => {
                let mut elements = self.syntax.elements.iter().map(|e| e.range);
                !elements.any(|range| range == change.range)
                    && !self.syntax.jsx.contains(&change.range)
            }
            CodeAction::SetAttribute { .. } | CodeAction::RemoveAttribute { .. } => true,
            _ => false,
        };
        let fresh = (!is_literal).then(|| Range {
            start: change.range.start,
            end: change.range.start + change.text.len(),
        });
        self.write_all(vec![change], touched, fresh, vacant, style)
    }

    /// Writes changes that do not overlap, in their order. The layout is about what is `touched`, and
    /// the elements that start in `fresh` afterwards. `vacant` is a place without JSX that gets some.
    fn write_all(
        &mut self,
        mut changes: Vec<Change>,
        touched: Vec<usize>,
        fresh: Option<Range>,
        vacant: Option<Range>,
        style: Option<Style>,
    ) -> Result<(), CodeError> {
        if changes.is_empty() {
            return Ok(());
        }
        let made = std::mem::take(&mut self.made);
        let bytes = (changes.iter())
            .map(|change| difference(change.range.of(&self.source), &change.text))
            .map(|trimmed| trimmed.range.len() + trimmed.text.len())
            .sum::<usize>();
        let mut step = Step::new(&self.source, changes.iter().map(copy).collect());
        step.fresh = fresh;
        let syntax = read(&step.source).ok_or(CodeError::InvalidResult)?;
        let (mut before, mut after) = self.versions(&step.source, &syntax);
        before.vacant = vacant;
        after.made = made.as_deref();
        verify::boundaries(before, after, &changes)?;
        verify::nesting(before.syntax, after.syntax)?;
        verify::permissions(before, after, self.scope, |module| self.is_own(module))?;

        let document = Rc::clone(&self.document);
        let (step, next, syntax) = if style.is_some() {
            let (step, next) = document.arranged(step.touching(touched));
            let syntax = read(&step.source).ok_or(CodeError::InvalidResult)?;
            let (mut before, mut after) = self.versions(&step.source, &syntax);
            before.vacant = vacant;
            after.made = made.as_deref();
            verify::permissions(before, after, self.scope, |module| self.is_own(module))?;
            (step, next, syntax)
        } else {
            let next = self.engine.document(step.source.clone(), self.file);
            (step, next, syntax)
        };
        self.expect_known_attributes((&document, &self.syntax), (&next, &syntax))?;
        let mut moved = document.remap(&step, &next);
        // Something else can now be where a replaced node was.
        for (node, start) in document.starts() {
            if changes.iter().any(|c| c.range.contains(start)) {
                let replaced = moved.iter_mut().filter(|n: &&mut NodeRemap| n.from == node);
                replaced.for_each(|n| n.to = None);
            }
        }
        self.tracker.follow(moved);
        self.bytes += bytes;
        if style.is_some() {
            changes = vec![difference(&self.source, &step.source)];
        }
        self.steps.push(changes);
        self.source = step.source;
        self.document = Rc::new(next);
        self.syntax = syntax;
        Ok(())
    }

    fn is_own(&self, module: &str) -> bool {
        self.own_import && module == self.engine.catalog.module
    }

    /// No component of Nox got an attribute that the catalog does not know. Those that were there
    /// can stay.
    fn expect_known_attributes(
        &self,
        before: (&crate::Document, &Syntax),
        after: (&crate::Document, &Syntax),
    ) -> Result<(), CodeError> {
        let catalog = &self.engine.catalog;
        let unknown = |(document, syntax): (&crate::Document, &Syntax)| {
            let layers = document.model.layers.iter();
            let named: HashMap<_, _> = layers.map(|l| (l.id.as_str(), &l.name)).collect();
            let of_nox = document.starts().filter(|(id, _)| id.starts_with('n'));
            let names: HashMap<_, _> = of_nox
                .filter_map(|(id, start)| Some((start, (*named.get(id)?).clone())))
                .collect();
            let mut found = Vec::new();
            for element in &syntax.elements {
                let Some(component) = names.get(&element.range.start) else {
                    continue;
                };
                let given = element
                    .attributes
                    .iter()
                    .filter_map(|(name, ..)| name.clone());
                let wrong = given.filter_map(|name| {
                    let instead = catalog.attribute_problem(component, &name)?;
                    Some((component.clone(), name, instead))
                });
                found.extend(wrong);
            }
            found
        };
        let mut old = unknown(before);
        for new in unknown(after) {
            if let Some(at) = old.iter().position(|o| *o == new) {
                old.swap_remove(at);
                continue;
            }
            let (component, name, instead) = new;
            return Err(CodeError::UnknownAttribute {
                component,
                name,
                instead,
            });
        }
        Ok(())
    }

    fn versions<'v>(&'v self, source: &'v str, syntax: &'v Syntax) -> (Version<'v>, Version<'v>) {
        let before = Version {
            source: &self.source,
            syntax: &self.syntax,
            vacant: None,
            made: None,
            lent: false,
        };
        let after = Version {
            source,
            syntax,
            vacant: None,
            made: None,
            lent: false,
        };
        (before, after)
    }

    /// The position of a node of the original source.
    fn node(&self, id: &str) -> Result<usize, CodeError> {
        let action = Action::Insert {
            id: id.into(),
            name: String::new(),
            index: None,
            scope: None,
            slot: None,
        };
        let Action::Insert { id, .. } = self.tracker.translate(&action)? else {
            return Err(EditError::UnknownNode.into());
        };
        self.document
            .starts()
            .find(|(node, _)| *node == id)
            .map(|(_, start)| start)
            .ok_or(CodeError::Edit(EditError::UnknownNode))
    }

    fn plan(&self, action: &CodeAction, style: Style) -> Result<Option<Change>, CodeError> {
        let file = File {
            source: &self.source,
            syntax: &self.syntax,
            style,
        };
        match action {
            CodeAction::ReplaceDeclaration { symbol, code } => {
                file.replace_declaration(symbol, code)
            }
            CodeAction::ReplaceBody { symbol, code } => file.replace_body(symbol, code),
            CodeAction::AddFunction {
                component,
                code,
                after,
            } => file.add_function(component.as_deref(), code, after.as_deref()),
            CodeAction::AddState {
                component,
                name,
                setter,
                value_type,
                init,
            } => file.add_state(
                component,
                name,
                setter.as_deref(),
                value_type.as_deref(),
                init.as_deref(),
            ),
            CodeAction::AddConst {
                component,
                code,
                after,
            } => file.add_const(component.as_deref(), code, after.as_deref()),
            CodeAction::RemoveDeclaration { symbol } => file.remove_declaration(symbol),
            CodeAction::AddImport {
                module,
                name,
                alias,
                type_only,
            } => (file.add_import(module, name, alias.as_deref(), *type_only))
                .map(|change| change.map(|change| file.laid_import(change))),
            CodeAction::RemoveImport {
                module,
                name,
                alias,
            } => (file.remove_import(module, name, alias.as_deref()))
                .map(|change| change.map(|change| file.laid_import(change))),
            CodeAction::SetAttribute { id, name, code } => {
                file.set_attribute(self.node(id)?, name, code)
            }
            CodeAction::InsertJsx { id, index, code } if id == ROOT => {
                file.put_jsx(&self.document.root_place(*index)?.0, code)
            }
            CodeAction::InsertJsx { id, index, code } => {
                file.insert_jsx(self.node(id)?, *index, code)
            }
            CodeAction::WrapText {
                id,
                name,
                start,
                end,
                code,
            } => {
                let around = snippet::around(code)?;
                let characters = (start.unwrap_or(0), *end);
                (self.document)
                    .wrap_text(self.node(id)?, name, characters, around)
                    .map(Some)
                    .map_err(CodeError::Edit)
            }
            CodeAction::ReplaceRange { range, code } => self.replace_range(range, code),
            CodeAction::ReplaceSheet { .. } => Err(EditError::UnsupportedCommand.into()),
            CodeAction::RemoveAttribute { id, name } => file.remove_attribute(self.node(id)?, name),
            // `code` takes them apart.
            CodeAction::ConnectState { .. }
            | CodeAction::ConnectEvent { .. }
            | CodeAction::RenameState { .. } => Ok(None),
        }
    }

    fn replace_range(&self, id: &str, text: &str) -> Result<Option<Change>, CodeError> {
        if !source::is_current(id, self.original) {
            return Err(CodeError::StaleRange);
        }
        let nodes = nodes(self.engine, self.original);
        let handle = source::issue(self.original, &self.original_syntax, &nodes, self.scope)
            .into_iter()
            .find(|handle| handle.id == id)
            .ok_or(CodeError::UnknownRange)?;
        let mut range = Range {
            start: handle.range.start,
            end: handle.range.end,
        };
        // A range that an earlier command touched no longer holds what the caller saw.
        for change in self.steps.iter().flatten() {
            let (at, by) = (change.range, change.text.len());
            if at.end <= range.start {
                range.start = range.start + by - at.len();
                range.end = range.end + by - at.len();
            } else if at.start < range.end || encloses(range, at) && at.start != range.end {
                return Err(CodeError::StaleRange);
            }
        }
        source::replace(
            &self.source,
            &self.syntax,
            handle.kind,
            &handle.symbol,
            range,
            text,
        )
    }

    fn finish(self, file: &str) -> Edited {
        let before = Version {
            source: self.original,
            syntax: &self.original_syntax,
            vacant: None,
            made: None,
            lent: false,
        };
        let after = Version {
            source: &self.source,
            syntax: &self.syntax,
            vacant: None,
            made: None,
            lent: false,
        };
        Edited {
            summary: verify::summary(before, after, file, self.bytes),
            nodes: self.tracker.finish(),
            shown: Some(Shown {
                preview: self.document.preview(),
                model: self.document.model.clone(),
            }),
            source: self.source,
        }
    }
}

/// The components in JSX that nothing in the file declares or imports, wherever that would be.
fn unknown_names(source: &str, syntax: &Syntax) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for element in &syntax.elements {
        let tag = element.name.of(source);
        let root = tag.split('.').next().unwrap_or(tag).trim();
        let is_component = root.starts_with(|c: char| c.is_uppercase()) || tag.contains('.');
        let is_known = !is_component
            || root == "this"
            || verify::is_top(syntax, root)
            || syntax.bindings.iter().any(|(name, _)| name == root)
            || found.iter().any(|name| name == root);
        if !is_known {
            found.push(root.to_owned());
        }
    }
    found
}

fn copy(change: &Change) -> Change {
    Change {
        range: change.range,
        text: change.text.clone(),
    }
}

/// The smallest single change that turns one text into the other.
fn difference(old: &str, new: &str) -> Change {
    let common = |a: &mut dyn Iterator<Item = char>, b: &mut dyn Iterator<Item = char>| {
        a.zip(b)
            .take_while(|(a, b)| a == b)
            .map(|(c, _)| c.len_utf8())
            .sum::<usize>()
    };
    let start = common(&mut old.chars(), &mut new.chars());
    let (rest, other) = (
        old.get(start..).unwrap_or_default(),
        new.get(start..).unwrap_or_default(),
    );
    let end = common(&mut rest.chars().rev(), &mut other.chars().rev());
    Change {
        range: Range {
            start,
            end: old.len() - end,
        },
        text: other
            .get(..other.len() - end)
            .unwrap_or_default()
            .to_string(),
    }
}
