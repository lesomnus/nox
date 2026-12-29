//! Tasks: a scope someone granted, and the in-memory transaction that stays inside it.
//!
//! A human session begins every task, for itself or for an AI session, and is the only one who
//! can widen its scope. The files on disk do not change before the commit.
//!
//! Permission to write code is not permission to run it. Code from an AI session stays out of the
//! working content until the execution policy or the approver lets it in. See PROTOCOL.md.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::checks::{Checked, Types};
use crate::documents::{Change, check_size, in_json};
use crate::engine_api::{
    Action, Allow, ChangeSummary, CodeAction, EditCommand, Edited, Scope, ScopeTarget, guarded,
    is_sheet, leaves,
};
use crate::error::{Code, Failure, Outcome};
use crate::history::Entry;
use crate::leases::grants;
use crate::preview::Working;
use crate::protocol::{
    CodeKind, DocumentExtract, DocumentOutline, DocumentRanges, Edit, LeaseAcquire, LeaseGrant,
    LeaseRelease, Operation, SessionKind, Settle, Target, TaskAttach, TaskBatch, TaskBegin,
    TaskCommit, TaskExecutionResolve, TaskExpand, TaskPreview, TaskRead, TaskResolve, TaskRollback,
    TaskRun, TaskSubmit,
};
use crate::studio::{Actor, Core, ExecutionPolicy};

mod amend;
mod kept;
mod reach;
mod rebase;
mod undo;
use amend::Amendments;
pub(crate) use kept::Keeper;
use reach::Reached;
use rebase::Lost;
use undo::{Made, Turned};

const NOTE_LIMIT: usize = 8_000;
/// How many finished tasks can still be looked up.
const CLOSED_LIMIT: usize = 100;
/// How many edits an agent sends at once.
const BATCH_LIMIT: usize = 200;
/// A person changes as many layers as are selected, in one step. A request cannot hold many more.
const SELECTION_LIMIT: usize = 20_000;

/// Refuses an edit of nothing, and one of too much.
fn expect_size(edits: &[Edit], caller: &Actor, what: &str) -> Outcome<()> {
    let count: usize = edits.iter().map(Edit::size).sum();
    let limit = match caller.kind {
        SessionKind::Ai => BATCH_LIMIT,
        SessionKind::Human | SessionKind::Tool => SELECTION_LIMIT,
    };
    if count == 0 || count > limit {
        return Err(invalid(&format!("{what} must have 1 to {limit} edits.")));
    }
    Ok(())
}
/// The bytes of a request to an AI session.
const REQUEST_LIMIT: usize = 64_000;

/// Whether an edit only changes values, which puts nothing into anything.
fn is_value(command: &EditCommand) -> bool {
    match command {
        EditCommand::Code(_) => false,
        EditCommand::Design(c) => leaves(&c.action).iter().all(|a| {
            matches!(
                a,
                Action::Set { .. } | Action::Unset { .. } | Action::Class { .. }
            )
        }),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Editing,
    Previewed,
    /// Finished by the actor and waiting for the approver.
    Submitted,
    Committed,
    RolledBack,
    Cancelled,
}

/// Whether the code an AI session wrote in this task may run in a preview.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Execution {
    /// The drafts contain nothing but design edits, or a person wrote them.
    NotNeeded,
    Pending,
    Approved,
    Denied,
}

impl State {
    fn active(self) -> bool {
        matches!(self, State::Editing | State::Previewed | State::Submitted)
    }
}

/// Which parts of a document a task may change.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Place {
    whole: bool,
    components: BTreeSet<String>,
    functions: BTreeSet<String>,
    jsx: BTreeSet<String>,
}

impl Place {
    fn merge(&mut self, more: Place) {
        self.whole |= more.whole;
        self.components.extend(more.components);
        self.functions.extend(more.functions);
        self.jsx.extend(more.jsx);
    }

    fn view(&self, document: &str) -> Value {
        json!({
            "document": document,
            "components": (!self.whole).then_some(&self.components),
            "functions": self.functions,
            "jsx": self.jsx,
        })
    }

    fn targets(&self) -> Vec<ScopeTarget> {
        if self.whole {
            return vec![ScopeTarget::File];
        }
        let components = self.components.iter().cloned().map(ScopeTarget::Component);
        let functions = self.functions.iter().cloned().map(ScopeTarget::Function);
        let jsx = self.jsx.iter().cloned().map(ScopeTarget::Jsx);
        components.chain(functions).chain(jsx).collect()
    }
}

/// Everything a task may do.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Permissions {
    targets: BTreeMap<String, Place>,
    operations: BTreeSet<Operation>,
    code: BTreeSet<CodeKind>,
    imports: BTreeSet<String>,
    /// A person changes a file at once, and may give a style sheet another text.
    #[serde(skip)]
    sheets: bool,
}

impl Permissions {
    fn new(
        targets: Vec<Target>,
        operations: Vec<Operation>,
        code: Vec<CodeKind>,
        imports: Vec<String>,
    ) -> Outcome<Self> {
        let given = targets.len();
        let mut places = BTreeMap::new();
        for target in targets {
            let named = [&target.components, &target.functions, &target.jsx];
            let whole = named.iter().all(|names| names.is_none());
            if !whole && named.iter().all(|n| n.as_ref().is_none_or(Vec::is_empty)) {
                return Err(invalid(
                    "Name a component, function or jsx, or omit all three for the file.",
                ));
            }
            let set = |names: Option<Vec<String>>| names.into_iter().flatten().collect();
            let place = Place {
                whole,
                components: set(target.components),
                functions: set(target.functions),
                jsx: set(target.jsx),
            };
            places.insert(target.document, place);
        }
        if places.len() != given {
            return Err(invalid("Name each target document only once."));
        }
        if imports.iter().any(String::is_empty) {
            return Err(invalid("Name the modules whose imports may change."));
        }
        Ok(Self {
            targets: places,
            operations: operations.into_iter().collect(),
            code: code.into_iter().collect(),
            imports: imports.into_iter().collect(),
            sheets: false,
        })
    }

    fn does_nothing(&self) -> bool {
        self.operations.is_empty() && self.code.is_empty() && self.imports.is_empty()
    }

    fn merge(&mut self, more: Permissions) {
        for (document, place) in more.targets {
            self.targets.entry(document).or_default().merge(place);
        }
        self.operations.extend(more.operations);
        self.code.extend(more.code);
        self.imports.extend(more.imports);
    }

    fn view(&self) -> Value {
        json!({
            "targets": self.targets.iter().map(|(id, p)| p.view(id)).collect::<Vec<_>>(),
            "operations": self.operations,
            "code": self.code,
            "imports": self.imports,
        })
    }

    /// What the engine enforces. It has one permission for JSX, whether a design or a code command
    /// changes it, so a batch with `design` commands only gets it from their own permission.
    fn scope(&self, document: &str, design: bool) -> Scope {
        let targets = self.targets.get(document).map(Place::targets);
        Scope {
            targets: targets.unwrap_or_default(),
            allow: Allow {
                jsx: design || self.code.contains(&CodeKind::Jsx),
                logic: !design && self.code.contains(&CodeKind::Logic),
            },
            imports: if design {
                Vec::new()
            } else {
                self.imports.iter().cloned().collect()
            },
        }
    }

    /// Checks the kind of a command. The engine checks what it really changes.
    fn permit(&self, edit: &Edit) -> Outcome<()> {
        let denied = |operation: Value| {
            Failure::new(
                Code::OperationDenied,
                "The task does not allow this kind of change.",
            )
            .with(json!({ "operation": operation }))
        };
        let EditCommand::Code(command) = &edit.command else {
            let operations = edit.operations();
            return match operations.iter().find(|o| !self.operations.contains(o)) {
                Some(operation) => Err(denied(json!(operation))),
                None => Ok(()),
            };
        };
        let has = |kind| self.code.contains(&kind);
        let (allowed, needs) = match &command.action {
            CodeAction::SetAttribute { .. }
            | CodeAction::RemoveAttribute { .. }
            | CodeAction::ConnectEvent { .. }
            | CodeAction::InsertJsx { .. } => (has(CodeKind::Jsx), "jsx"),
            // The engine checks each part of it, with its import.
            CodeAction::ConnectState { .. } | CodeAction::RenameState { .. } => {
                (has(CodeKind::Jsx) && has(CodeKind::Logic), "jsx and logic")
            }
            CodeAction::AddFunction { .. }
            | CodeAction::AddState { .. }
            | CodeAction::AddConst { .. }
            | CodeAction::RemoveDeclaration { .. } => (has(CodeKind::Logic), "logic"),
            // These can change either. The engine compares the result.
            CodeAction::ReplaceDeclaration { .. } | CodeAction::ReplaceBody { .. } => {
                (!self.code.is_empty(), "jsx or logic")
            }
            CodeAction::AddImport { module, .. } | CodeAction::RemoveImport { module, .. } => {
                if self.imports.contains(module) || self.imports.contains("*") {
                    return Ok(());
                }
                return Err(Failure::new(
                    Code::ImportDenied,
                    format!("The task may not change what is loaded from {module}."),
                )
                .with(json!({ "module": module })));
            }
            // Only a person writes all of one, to take a rule back or to add one.
            CodeAction::ReplaceSheet { .. } => (self.sheets, "a whole style sheet"),
            CodeAction::ReplaceRange { .. } => (
                !self.code.is_empty() || !self.imports.is_empty(),
                "jsx, logic or imports",
            ),
        };
        if allowed {
            Ok(())
        } else {
            Err(denied(json!(needs)))
        }
    }
}

/// The working copy of one file. It exists only while the task holds the file's lease.
#[derive(Clone, Serialize, Deserialize)]
struct Draft {
    #[serde(skip)]
    token: u64,
    base_revision: String,
    base: String,
    revision: String,
    source: String,
    /// The last version that may run, if this one may not.
    shown: Option<(String, String)>,
    /// An AI session wrote code in this version.
    code: bool,
    /// What changed since the base, by symbol.
    changes: Option<ChangeSummary>,
    /// What it can reach that the base cannot. Only for the work of an AI session.
    #[serde(default)]
    reached: Reached,
}

impl Draft {
    /// The revision and text the next edits are made for.
    fn start(&self, from_base: bool) -> (&str, &str) {
        if from_base {
            (&self.base_revision, &self.base)
        } else {
            (&self.revision, &self.source)
        }
    }

    fn view(&self, document: &str) -> Value {
        json!({
            "document": document,
            "baseRevision": self.base_revision,
            "revision": self.revision,
            "source": self.source,
            "preview": self.shown.as_ref().map(|(revision, source)| json!({
                "revision": revision,
                "source": source,
            })),
        })
    }
}

struct Expansion {
    id: String,
    wanted: Permissions,
    reason: String,
}

#[derive(Serialize, Deserialize)]
pub struct Task {
    id: String,
    summary: String,
    /// All that was asked for, if the summary is only the start of it.
    #[serde(default)]
    request: Option<String>,
    /// What the page knows about the last request and the person did not write.
    #[serde(default)]
    context: Option<String>,
    actor: Actor,
    approver: String,
    /// Digests of the keys of that session and of those before it in the same window, by which the
    /// window is known when it comes back.
    approver_keys: Vec<String>,
    allowed: Permissions,
    /// The approver commits the result, not the actor.
    review: bool,
    note: String,
    state: State,
    reason: Option<String>,
    /// Counts the changes to the drafts. A commit names the step that was previewed.
    step: u64,
    drafts: BTreeMap<String, Draft>,
    commands: Vec<Value>,
    #[serde(skip)]
    expansion: Option<Expansion>,
    decisions: BTreeMap<String, bool>,
    /// What the approver answered, so that nobody is asked the same twice.
    #[serde(skip)]
    answered: Vec<Expansion>,
    /// What the approver asked for after the request.
    #[serde(default)]
    follow_ups: Vec<String>,
    /// The last of them has no result yet.
    #[serde(default)]
    asked: bool,
    /// What is wrong with the types of its drafts. Only for the work of an AI session.
    #[serde(default)]
    types: Types,
    /// The approver refused to run the code of the current drafts.
    denied: bool,
    /// The history entry that this change completes.
    extend: Option<String>,
    /// What the approver changed by hand since the actor submitted.
    amended: Amendments,
    /// What the AI session did, step by step, as far as it can still be taken back.
    #[serde(default)]
    made: Vec<Made>,
    /// How it ended, for a task without drafts.
    ended: Option<(Execution, Vec<Value>)>,
    /// What the approver agreed to by name, for this task only. See `reach.rs`.
    #[serde(default)]
    acknowledged: BTreeSet<String>,
    /// What it could reach when it ended.
    #[serde(default)]
    reached: Vec<Value>,
    /// Whether everybody was told that the window of the approver is closed.
    #[serde(skip)]
    unattended: bool,
    /// How often the drafts were put on top of what something else saved.
    rebased: u64,
    /// What was in the drafts of a task that was cancelled, by document.
    lost: BTreeMap<String, Lost>,
}

#[derive(Default)]
pub struct Tasks {
    /// Keyed by issue number, so iteration is oldest first.
    all: BTreeMap<u64, Task>,
    issued: u64,
}

impl Tasks {
    fn number(id: &str) -> Option<u64> {
        id.strip_prefix("t-")?.parse().ok()
    }

    pub(crate) fn get(&self, id: &str) -> Outcome<&Task> {
        Self::number(id)
            .and_then(|n| self.all.get(&n))
            .ok_or_else(|| Failure::new(Code::TaskNotFound, "There is no such task."))
    }

    /// The approver of an open task of this session.
    pub fn approver(&self, id: &str, actor: &str) -> Outcome<String> {
        let task = self.get(id)?;
        if task.actor.id != actor {
            return Err(Failure::new(
                Code::Forbidden,
                "This task belongs to another session.",
            ));
        }
        if !task.state.active() {
            return Err(task.closed());
        }
        Ok(task.approver.clone())
    }

    fn get_mut(&mut self, id: &str) -> Option<&mut Task> {
        self.all.get_mut(&Self::number(id)?)
    }

    fn insert(&mut self, make: impl FnOnce(String) -> Task) -> String {
        self.issued += 1;
        let id = format!("t-{}", self.issued);
        self.all.insert(self.issued, make(id.clone()));
        let closed: Vec<_> = self
            .all
            .iter()
            .filter(|(_, t)| !t.state.active())
            .map(|(n, _)| *n)
            .collect();
        for number in closed.iter().rev().skip(CLOSED_LIMIT) {
            self.all.remove(number);
        }
        id
    }

    pub(crate) fn on<'a>(&'a self, document: &'a str) -> impl Iterator<Item = &'a Task> {
        self.all
            .values()
            .filter(move |t| t.state.active() && t.drafts.contains_key(document))
    }

    /// The draft of the document, if a task has one.
    pub fn working(&self, document: &str) -> Option<Working<'_>> {
        let mut active = self.all.values().filter(|t| t.state.active());
        active.find_map(|task| {
            let draft = task.drafts.get(document)?;
            let (revision, source) = match &draft.shown {
                Some((revision, source)) => (revision, source),
                None => (&draft.revision, &draft.source),
            };
            Some(Working {
                revision,
                source,
                task: Some((&task.id, task.step)),
                withheld: draft
                    .shown
                    .is_some()
                    .then(|| (draft.revision.as_str(), task.execution())),
            })
        })
    }

    pub fn views(&self) -> Vec<Value> {
        self.all
            .values()
            .map(|task| {
                let mut view = task.view();
                view["drafts"] = task.changed_drafts();
                view
            })
            .collect()
    }

    /// The files of a task for a check of their types. `made` replaces what is in a draft.
    pub(crate) fn checked(&self, id: &str, made: &BTreeMap<String, String>) -> Vec<Checked> {
        let drafts = self.get(id).map(|t| t.drafts.iter());
        let files = drafts
            .into_iter()
            .flatten()
            .map(|(document, draft)| Checked {
                document: document.clone(),
                source: made.get(document).unwrap_or(&draft.source).clone(),
                base: draft.base.clone(),
            });
        files.collect()
    }

    /// What is known about the types of an open task, if an AI session works on it.
    pub(crate) fn types_of(&mut self, id: &str) -> Option<&mut Types> {
        let task = self.get_mut(id)?;
        (task.is_foreign() && task.state.active()).then_some(&mut task.types)
    }

    /// The open tasks of AI sessions.
    pub(crate) fn foreign(&self) -> Vec<String> {
        let all = self.all.values();
        all.filter(|t| t.is_foreign() && t.state.active())
            .map(|t| t.id.clone())
            .collect()
    }

    /// Whether the session works on a task that allows this document.
    pub fn targeted(&self, session: &str, document: &str) -> bool {
        self.all.values().any(|t| {
            t.state.active() && t.actor.id == session && t.allowed.targets.contains_key(document)
        })
    }

    /// Whether the task that holds this lease waits for its approver. The actor has nothing left
    /// to do then, so its silence must not cost the result.
    pub fn waiting(&self, document: &str, token: u64) -> bool {
        self.on(document).any(|t| {
            t.state == State::Submitted && t.drafts.get(document).is_some_and(|d| d.token == token)
        })
    }

    /// Takes over the new token of a lease that its holder kept.
    pub fn renew_token(&mut self, document: &str, token: u64) {
        for task in self.all.values_mut().filter(|t| t.state.active()) {
            if let Some(draft) = task.drafts.get_mut(document) {
                draft.token = token;
            }
        }
    }

    /// Whether the session works on a task, or waits for the answer to one.
    pub fn busy(&self, session: &str) -> bool {
        self.all
            .values()
            .any(|t| t.actor.id == session && t.state.active())
    }
}

impl Task {
    /// The drafts that are different from their files, by document.
    pub(crate) fn changed(&self) -> impl Iterator<Item = (&str, &str)> {
        let changed = self.drafts.iter().filter(|(_, d)| d.source != d.base);
        changed.map(|(id, draft)| (id.as_str(), draft.source.as_str()))
    }

    /// What a commit by this session would write, by document.
    pub(crate) fn texts_for(&self, session: &str) -> Vec<(String, String)> {
        if self.approver != session && self.actor.id != session {
            return Vec::new();
        }
        let text = |(id, draft): (&String, &Draft)| (id.clone(), draft.source.clone());
        self.drafts.iter().map(text).collect()
    }

    fn view(&self) -> Value {
        let mut view = json!({
            "id": self.id,
            "summary": self.summary,
            "request": self.request,
            "context": self.context,
            "actor": self.actor.id,
            // The session itself may be gone by now.
            "by": { "kind": self.actor.kind, "label": self.actor.label },
            "approver": self.approver,
            "unattended": self.unattended,
            "attached": self.drafts.keys().collect::<Vec<_>>(),
            "review": self.review,
            "note": self.note,
            "state": self.state,
            "reason": self.reason,
            "step": self.step,
            "execution": self.execution(),
            "changes": self.changes(),
            "capabilities": self.capabilities(),
            "acknowledged": self.acknowledged,
            "expansion": self.expansion.as_ref().map(|e| {
                let mut view = e.wanted.view();
                view["id"] = json!(e.id);
                view["reason"] = json!(e.reason);
                view
            }),
            "decisions": self.decisions,
            "followUps": self.follow_ups,
            "asked": self.asked,
            "types": self.types.view(),
            "byHand": self.amended.view(),
            "rebased": self.rebased,
            "lost": self.lost.iter().map(|(document, lost)| json!({
                "document": document,
                "path": lost.path,
            })).collect::<Vec<_>>(),
        });
        if let (Some(view), Value::Object(allowed)) = (view.as_object_mut(), self.allowed.view()) {
            view.extend(allowed);
        }
        view
    }

    /// Whether an AI session does the work and a person decides about it.
    fn delegated(&self) -> bool {
        self.actor.id != self.approver
    }

    fn execution(&self) -> Execution {
        if let Some((execution, _)) = &self.ended {
            return *execution;
        }
        if self.drafts.values().any(|d| d.shown.is_some()) {
            if self.denied {
                Execution::Denied
            } else {
                Execution::Pending
            }
        } else if self.drafts.values().any(|d| d.code) {
            Execution::Approved
        } else {
            Execution::NotNeeded
        }
    }

    /// What the task did so far, by file and symbol.
    fn changes(&self) -> Vec<Value> {
        if let Some((_, changes)) = &self.ended {
            return changes.clone();
        }
        let changed = self.drafts.iter().filter_map(|(document, draft)| {
            let mut view = json!(draft.changes.as_ref()?);
            view["document"] = json!(document);
            Some(view)
        });
        changed.collect()
    }

    /// Lets the current drafts run.
    fn allow_execution(&mut self) {
        self.denied = false;
        for draft in self.drafts.values_mut() {
            draft.shown = None;
        }
    }

    /// The drafts that differ from their files. One whose changes a person took back stays, since
    /// they can undo that.
    fn changed_drafts(&self) -> Value {
        self.drafts
            .iter()
            .filter(|(document, draft)| {
                draft.revision != draft.base_revision || self.amended.touch(document)
            })
            .map(|(document, draft)| draft.view(document))
            .collect()
    }

    fn closed(&self) -> Failure {
        Failure::new(Code::TaskClosed, "This task has already ended.")
            .with(json!({ "state": self.state, "reason": self.reason }))
    }
}

/// The code and imports that edits of a person need. They say everything they do, so they may do
/// just that.
fn asks(edits: &[Edit]) -> (Vec<CodeKind>, Vec<String>) {
    let mut code = Vec::new();
    let mut imports = BTreeSet::new();
    for action in edits.iter().filter_map(Edit::code) {
        code = vec![CodeKind::Jsx, CodeKind::Logic];
        match action {
            CodeAction::AddImport { module, .. } | CodeAction::RemoveImport { module, .. } => {
                imports.insert(module.clone());
            }
            CodeAction::ConnectState { .. } => {
                imports.insert("react".to_owned());
            }
            _ => {}
        }
    }
    (code, imports.into_iter().collect())
}

fn check_context(context: Option<&str>) -> Outcome<()> {
    if context.is_some_and(|c| c.is_empty() || c.len() > REQUEST_LIMIT) {
        return Err(invalid("The context must have 1 to 64000 bytes."));
    }
    Ok(())
}

/// What the engine may change in a document for a request that edits and saves at once.
pub(crate) fn scope_of_run(all: &[Edit], own: &[&Edit], document: &str) -> Option<Scope> {
    let operations: BTreeSet<_> = all.iter().flat_map(Edit::operations).collect();
    let (code, imports) = asks(all);
    let allowed = Permissions::new(
        vec![Target::whole(document)],
        operations.into_iter().collect(),
        code,
        imports,
    );
    let code = own.iter().any(|e| e.code().is_some());
    Some(allowed.ok()?.scope(document, !code))
}

fn invalid(message: &str) -> Failure {
    Failure::new(Code::InvalidRequest, message)
}

impl Core {
    pub(crate) fn announce_task(&mut self, id: &str) -> Outcome<Value> {
        let view = self.tasks.get(id)?.view();
        self.emit("task.changed", json!({ "task": view.clone() }));
        Ok(json!({ "task": view }))
    }

    fn announce_drafts<'a>(&mut self, id: &str, documents: impl Iterator<Item = &'a String>) {
        self.look_at_types(id);
        let Ok(task) = self.tasks.get(id) else {
            return;
        };
        // A draft that returned to its base has to be announced too.
        let drafts: Vec<_> = documents
            .filter_map(|d| Some(task.drafts.get(d)?.view(d)))
            .collect();
        let data = json!({
            "task": id,
            "step": task.step,
            "state": task.state,
            "execution": task.execution(),
            "changes": task.changes(),
            "capabilities": task.capabilities(),
            "acknowledged": task.acknowledged,
            "types": task.types.view(),
            "byHand": task.amended.view(),
            "rebased": task.rebased,
            "drafts": drafts,
        });
        self.emit("task.draft", data);
    }

    /// Fails while a task has a working copy of the document, since a change from elsewhere
    /// would pull the base out from under it.
    pub(crate) fn expect_idle(&self, document: &str) -> Outcome<()> {
        match self.tasks.on(document).next() {
            None => Ok(()),
            Some(task) => Err(Failure::new(
                Code::DocumentBusy,
                "A task is changing this document.",
            )
            .with(json!({ "document": document, "task": task.id }))),
        }
    }

    pub(crate) fn begin(&mut self, caller: &Actor, params: TaskBegin) -> Outcome<Value> {
        if caller.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "A human session has to begin the task and name the AI session as its actor.",
            ));
        }
        if params.summary.is_empty() || params.summary.len() > 2_000 {
            return Err(invalid("The summary must have 1 to 2000 bytes."));
        }
        let request = params.request.filter(|text| *text != params.summary);
        if (request.as_ref()).is_some_and(|r| r.is_empty() || r.len() > REQUEST_LIMIT) {
            return Err(invalid("The request must have 1 to 64000 bytes."));
        }
        check_context(params.context.as_deref())?;
        let allowed = Permissions::new(
            params.targets,
            params.operations,
            params.code,
            params.imports,
        )?;
        if allowed.does_nothing() {
            return Err(invalid("Allow at least one kind of change."));
        }
        let documents = grants(&params.leases)?;
        for document in allowed.targets.keys() {
            self.sync(document)?;
        }
        if !documents.iter().eq(allowed.targets.keys()) {
            return Err(Failure::new(
                Code::LeaseRequired,
                "Pass the lease of every target document, and no other.",
            ));
        }
        let actor = params.actor.unwrap_or_else(|| caller.id.clone());
        // Leases the actor already got from this caller stay; the others move now.
        let (given, own): (Vec<_>, Vec<_>) = params.leases.into_iter().partition(|grant| {
            self.leases.get(&grant.document).is_some_and(|lease| {
                actor != caller.id
                    && lease.owner == actor
                    && lease.origin.as_ref() == Some(&caller.id)
            })
        });
        for grant in &given {
            self.leases.check(&actor, grant)?;
            self.expect_idle(&grant.document)?;
        }
        if actor == caller.id {
            for grant in &own {
                self.leases.check(&caller.id, grant)?;
                self.expect_idle(&grant.document)?;
            }
        } else {
            self.hand_over(caller, &actor, &own, None, params.settle)?;
        }

        let mut drafts = BTreeMap::new();
        for document in documents {
            let draft = self.draft(&document)?;
            drafts.insert(document, draft);
        }
        let actor = match self.sessions.get(&actor) {
            Some(session) => Actor {
                id: actor,
                kind: session.kind,
                label: session.label.clone(),
            },
            None => caller.clone(),
        };
        let approver_keys = vec![self.key_of(&caller.id)];
        let id = self.tasks.insert(|id| Task {
            id,
            summary: params.summary,
            request,
            context: params.context,
            review: params.review && actor.id != caller.id,
            actor,
            approver: caller.id.clone(),
            approver_keys,
            allowed,
            note: String::new(),
            state: State::Editing,
            reason: None,
            step: 0,
            drafts,
            commands: Vec::new(),
            expansion: None,
            decisions: BTreeMap::new(),
            answered: Vec::new(),
            follow_ups: Vec::new(),
            asked: false,
            types: Types::default(),
            denied: false,
            extend: None,
            amended: Amendments::default(),
            made: Vec::new(),
            ended: None,
            acknowledged: BTreeSet::new(),
            reached: Vec::new(),
            unattended: false,
            rebased: 0,
            lost: BTreeMap::new(),
        });
        self.announce_task(&id)
    }

    /// A working copy of the current content, bound to the current lease.
    fn draft(&self, document: &str) -> Outcome<Draft> {
        let current = self.document(document)?;
        let lease = self
            .leases
            .get(document)
            .ok_or_else(|| Failure::new(Code::LeaseRequired, "The lease is gone."))?;
        Ok(Draft {
            token: lease.token,
            base_revision: current.revision.clone(),
            base: current.source.clone(),
            revision: current.revision.clone(),
            source: current.source.clone(),
            shown: None,
            code: false,
            changes: None,
            reached: Reached::default(),
        })
    }

    /// Settles the caller's own unfinished tasks on the documents, then moves the leases.
    pub(crate) fn hand_over(
        &mut self,
        caller: &Actor,
        to: &str,
        leases: &[LeaseGrant],
        ttl: Option<u64>,
        settle: Settle,
    ) -> Outcome<()> {
        let ttl = self.ttl(ttl)?;
        self.check_delegation(caller, to, leases)?;
        let pending: BTreeSet<String> = leases
            .iter()
            .flat_map(|l| self.tasks.on(&l.document))
            .map(|t| t.id.clone())
            .collect();
        for task in pending {
            match settle {
                Settle::Commit => {
                    self.finish(&task)?;
                }
                Settle::Rollback => self.close(&task, State::RolledBack, None),
            }
        }
        let documents: Vec<_> = leases.iter().map(|l| l.document.clone()).collect();
        self.transfer(caller, to, &documents, ttl);
        Ok(())
    }

    /// Everything that must hold before the caller changes a task: the task is open, the caller is
    /// its actor or, where that is enough, its approver, every lease is the one the drafts were made under, and the base is current.
    fn guard(&mut self, caller: &Actor, id: &str) -> Outcome<()> {
        if self.tasks.get(id)?.actor.id != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "This task belongs to another session.",
            ));
        }
        self.intact(id)
    }

    fn intact(&mut self, id: &str) -> Outcome<()> {
        let documents: Vec<_> = self.tasks.get(id)?.drafts.keys().cloned().collect();
        for document in documents {
            // Discards the task if the file changed outside.
            let _ = self.sync(&document);
        }
        let task = self.tasks.get(id)?;
        if !task.state.active() {
            return Err(task.closed());
        }
        for (document, draft) in &task.drafts {
            let grant = LeaseGrant {
                document: document.clone(),
                token: draft.token,
            };
            self.leases.check(&task.actor.id, &grant)?;
            self.expect(document, &draft.base_revision)?;
        }
        Ok(())
    }

    /// Checks one edit against the permissions and the draft it was made for.
    fn permit(&self, task: &Task, edit: &Edit, from_base: bool) -> Outcome<()> {
        task.allowed.permit(edit)?;
        let details = json!({ "document": edit.document });
        if !task.allowed.targets.contains_key(&edit.document) {
            return Err(
                Failure::new(Code::OutOfScope, "The task does not include this document.")
                    .with(details),
            );
        }
        let Some(draft) = task.drafts.get(&edit.document) else {
            return Err(Failure::new(
                Code::LeaseRequired,
                "Acquire the lease of this document and attach it to the task first.",
            )
            .with(details));
        };
        let (revision, _) = draft.start(from_base);
        if revision != edit.revision {
            return Err(Failure::new(
                Code::RevisionConflict,
                "The edit was made for another version of the draft.",
            )
            .with(json!({ "document": edit.document, "revision": revision })));
        }
        Ok(())
    }

    /// Refuses an edit after which a component renders itself without end, also through others in
    /// other files. `own` is what the task makes of a document.
    pub(crate) fn expect_no_circle<'a>(
        &'a self,
        document: &str,
        versions: (&str, &str),
        code: bool,
        own: &dyn Fn(&str) -> Option<&'a str>,
    ) -> Outcome<()> {
        let path = &self.document(document)?.relative;
        let load = |module: &str| {
            self.file_of(module, &|id| {
                let known = own(id).or_else(|| Some(self.working(id).ok()?.source));
                known.map(str::to_owned)
            })
        };
        let reason = guarded(|| self.engine.circle(path, versions, code, &load))?;
        let details = json!({ "document": document, "reason": "circle" });
        reason.map_or(Ok(()), |reason| {
            Err(Failure::new(Code::EditRejected, reason).with(details))
        })
    }

    /// Applies all edits or none. Every edit is checked and computed before a draft changes.
    pub(crate) fn batch(&mut self, caller: &Actor, params: TaskBatch) -> Outcome<Value> {
        expect_size(&params.edits, caller, "A batch")?;
        self.guard(caller, &params.task)?;
        let task = self.tasks.get(&params.task)?;
        let mut grouped: BTreeMap<&str, (Vec<usize>, Vec<EditCommand>)> = BTreeMap::new();
        for (index, edit) in params.edits.iter().enumerate() {
            self.permit(task, edit, params.from_base)
                .map_err(|f| at(f, index))?;
            if caller.kind == SessionKind::Ai {
                // Its work could never be saved, so it hears of that before it does the rest.
                self.expect_writable(&edit.document, caller)
                    .map_err(|f| at(f, index))?;
            }
            let (indices, commands) = grouped.entry(&edit.document).or_default();
            indices.push(index);
            commands.push(edit.command.clone());
        }
        let is_code = |c: &EditCommand| matches!(c, EditCommand::Code(_));
        let mut results = Vec::new();
        // A property that one file gets can be set in the others with the same edit.
        let gives = |c: &EditCommand| match c {
            EditCommand::Code(_) => true,
            EditCommand::Design(c) => (leaves(&c.action).iter())
                .any(|a| matches!(a, Action::Expose { .. } | Action::Extract { .. })),
        };
        let mut order: Vec<_> = grouped.iter().collect();
        order.sort_by_key(|(_, (_, commands))| !commands.iter().any(gives));
        for (document, (indices, commands)) in order {
            let Some(draft) = task.drafts.get(*document) else {
                continue;
            };
            let code = commands.iter().any(is_code);
            let design = commands.iter().position(|c| !is_code(c));
            // The engine has one permission for JSX and would let the code use that of the design
            // commands.
            if let (true, Some(at_design)) = (code, design)
                && !task.allowed.code.contains(&CodeKind::Jsx)
            {
                let failure = Failure::new(
                    Code::OperationDenied,
                    "This task may not change JSX with code. Send design commands in a batch of their own.",
                );
                return Err(at(
                    failure.with(json!({ "operation": "jsx" })),
                    indices[at_design],
                ));
            }
            let (_, start) = draft.start(params.from_base);
            let path = &self.document(document)?.relative;
            let scope = task.allowed.scope(document, !code);
            let made = || {
                results
                    .iter()
                    .map(|(d, _, edited, ..): &(String, _, Edited, _, _, _)| {
                        (d.as_str(), edited.source.as_str())
                    })
            };
            let known = |id: &str| results.iter().any(|(d, ..)| d == id);
            let others = || task.changed().filter(|(id, _)| !known(id)).chain(made());
            let beside = self.beside((start, path), others())?;
            let engine = beside.as_ref().unwrap_or(&self.engine);
            let mut edited =
                guarded(|| engine.edit(start, path, &scope, commands))?.map_err(|failed| {
                    let index = indices.get(failed.index).copied().unwrap_or(indices[0]);
                    let reason = failed.error.code;
                    let code = match reason {
                        "out_of_scope" => Code::OutOfScope,
                        "operation_denied" => Code::OperationDenied,
                        "import_denied" => Code::ImportDenied,
                        _ => Code::EditRejected,
                    };
                    let details = json!({ "document": document, "reason": reason });
                    at(
                        Failure::new(code, failed.error.message).with(details),
                        index,
                    )
                })?;
            check_size(edited.source.len())?;
            // It can use another component now, unless only values changed.
            let later = if commands.iter().all(is_value) {
                None
            } else {
                Some(self.beside((&edited.source, path), others())?)
            };
            let now = later.as_ref().unwrap_or(&beside);
            let model = match (edited.shown.take(), now) {
                (Some(shown), Some(_)) if later.is_none() => in_json(&shown.model)?,
                (Some(shown), None) if beside.is_none() => {
                    self.know(&edited.source, path, shown);
                    self.model_beside(None, &edited.source, path)?
                }
                _ => self.model_beside(now.as_ref(), &edited.source, path)?,
            };
            let total = if start == draft.base {
                Some(edited.summary.clone())
            } else {
                guarded(|| self.engine.summarize(&draft.base, &edited.source, path))?
            };
            let reached = if task.is_foreign() {
                self.reach(&draft.base, &edited.source, path)?
            } else {
                Reached::default()
            };
            results.push(((*document).to_owned(), code, edited, model, total, reached));
        }

        for (document, code, edited, ..) in &results {
            let Some(draft) = task.drafts.get(document) else {
                continue;
            };
            let (_, before) = draft.start(params.from_base);
            let own = |id: &str| {
                let made = results.iter().find(|(d, ..)| d == id);
                let made = made.map(|(_, _, edited, ..)| edited.source.as_str());
                made.or_else(|| Some(task.drafts.get(id)?.source.as_str()))
            };
            let first = grouped.get(document.as_str()).map_or(0, |(i, _)| i[0]);
            if grouped
                .get(document.as_str())
                .is_some_and(|(_, c)| !c.iter().all(is_value))
            {
                self.expect_no_circle(document, (before, &edited.source), *code, &own)
                    .map_err(|f| at(f, first))?;
            }
        }

        let made = |(document, _, edited, ..): &(String, _, Edited, _, _, _)| {
            (document.clone(), edited.source.clone())
        };
        let made: BTreeMap<_, _> = results.iter().filter(|_| params.check).map(made).collect();
        let trusted = self.trusts();
        let expires = self.ttl(None)?.saturating_add(self.clock.now());
        let mut files = Vec::new();
        let mut changed = BTreeSet::new();
        let mut resumed = Vec::new();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            let foreign = task.is_foreign();
            let mut turned = BTreeMap::new();
            for (document, code, edited, model, total, reached) in results {
                let Some(draft) = task.drafts.get_mut(&document) else {
                    continue;
                };
                let revision = crate::workspace::revision(&edited.source);
                files.push(json!({
                    "document": document,
                    "revision": revision,
                    "source": edited.source,
                    "model": model,
                    "nodes": edited.nodes,
                    "summary": edited.summary,
                }));
                if draft.source == edited.source || params.dry_run {
                    continue;
                }
                let earlier = draft.clone();
                // Only code that is really there counts.
                let code = code && foreign && draft.start(params.from_base).1 != edited.source;
                // An address can come with a design edit too, and is loaded as soon as it shows.
                // This counts what nobody agreed to and not what this edit adds, because an edit
                // of the base starts over with an address that waited already.
                let code =
                    code || foreign && reached.grants().any(|g| !task.acknowledged.contains(g));
                let before = std::mem::replace(&mut draft.revision, revision);
                let before = (before, std::mem::replace(&mut draft.source, edited.source));
                let shown = draft.shown.take();
                let held = shown.is_some() && !params.from_base;
                if held || (code && !trusted) {
                    draft.shown = Some(shown.unwrap_or(before));
                }
                draft.code = code || (draft.code && !params.from_base);
                draft.changes = total;
                draft.reached = reached;
                if code {
                    task.denied = false;
                }
                turned.insert(document.clone(), Turned::of(&earlier, draft));
                changed.insert(document);
            }
            if !changed.is_empty() {
                if task.state == State::Submitted {
                    resumed = task
                        .drafts
                        .iter()
                        .map(|(d, f)| (d.clone(), f.token))
                        .collect();
                }
                task.step += 1;
                task.state = State::Editing;
                let by_hand = task.amended.settle();
                task.commands.extend(by_hand);
                if params.from_base {
                    let replaced =
                        |c: &Value| params.edits.iter().any(|e| c["document"] == e.document);
                    task.commands.retain(|c| !replaced(c));
                }
                let commands: Vec<_> = params.edits.iter().map(|e| json!(e)).collect();
                task.commands.extend(commands.iter().cloned());
                if params.from_base {
                    // It took the place of what was there.
                    task.made.clear();
                } else if foreign {
                    task.remember_step(turned, commands);
                }
            }
        }
        // The leases stood still while the task waited for its approver.
        for (document, token) in resumed {
            self.leases.extend(&document, token, expires);
        }
        let check = if params.check {
            let files = self.tasks.checked(&params.task, &made);
            let task = (!params.dry_run).then_some(params.task.as_str());
            // The edit is done, whatever becomes of the question.
            self.ask_types(&caller.id, task, &files).unwrap_or_default()
        } else {
            Value::Null
        };
        if !changed.is_empty() {
            self.announce_drafts(&params.task, changed.iter());
        }
        let view = self.tasks.get(&params.task)?.view();
        let applied = !params.dry_run;
        Ok(json!({ "task": view, "files": files, "applied": applied, "check": check }))
    }

    /// The drafts with what they are based on.
    fn drafts_view(&self, id: &str) -> Outcome<Value> {
        let task = self.tasks.get(id)?;
        let mut files = Vec::new();
        for (document, lost) in &task.lost {
            files.push(self.lost_view(document, lost)?);
        }
        for (document, draft) in &task.drafts {
            let path = &self.document(document)?.relative;
            let mut file = draft.view(document);
            file["path"] = json!(path);
            file["baseSource"] = json!(draft.base);
            let beside = self.beside((&draft.source, path), task.changed())?;
            file["model"] = self.model_beside(beside.as_ref(), &draft.source, path)?;
            file["summary"] = json!(draft.changes);
            files.push(file);
        }
        Ok(json!({
            "task": task.view(),
            "files": files,
            "commands": task.commands.iter().chain(task.amended.commands()).collect::<Vec<_>>(),
            "steps": task.steps_view(),
        }))
    }

    /// Like `preview`, but never changes the state of the task.
    pub(crate) fn read_task(&mut self, params: &TaskRead) -> Outcome<Value> {
        let documents: Vec<_> = self
            .tasks
            .get(&params.task)?
            .drafts
            .keys()
            .cloned()
            .collect();
        for document in documents {
            let _ = self.sync(&document);
        }
        self.drafts_view(&params.task)
    }

    /// The text a session may read: the draft of its task, or the working content.
    fn readable(&mut self, caller: &Actor, document: &str, task: Option<&str>) -> Outcome<String> {
        self.sync(document)?;
        let Some(id) = task else {
            return Ok(self.working(document)?.source.to_owned());
        };
        let task = self.tasks.get(id)?;
        if caller.id != task.actor.id && caller.id != task.approver {
            return Err(Failure::new(
                Code::Forbidden,
                "This task belongs to other sessions.",
            ));
        }
        if !task.state.active() {
            return Err(task.closed());
        }
        match task.drafts.get(document) {
            Some(draft) => Ok(draft.source.clone()),
            None => Ok(self.working(document)?.source.to_owned()),
        }
    }

    pub(crate) fn outline(&mut self, caller: &Actor, params: &DocumentOutline) -> Outcome<Value> {
        let source = self.readable(caller, &params.document, params.task.as_deref())?;
        let path = &self.document(&params.document)?.relative;
        let outline = guarded(|| self.engine.outline(&source, path))?;
        Ok(json!({ "document": params.document, "outline": outline }))
    }

    /// The file that a component made of these elements would get. Nothing is written.
    pub(crate) fn extract(&mut self, caller: &Actor, params: &DocumentExtract) -> Outcome<Value> {
        let source = self.readable(caller, &params.document, None)?;
        if crate::workspace::revision(&source) != params.revision {
            return Err(Failure::new(
                Code::RevisionConflict,
                "Source changed. Review the latest version before editing.",
            ));
        }
        let path = &self.document(&params.document)?.relative;
        let range = (params.id.as_str(), params.to.as_deref());
        let module = params.module.as_deref();
        let made = guarded(|| {
            self.engine
                .extract(&source, path, &params.name, range, module, params.scope)
        })?;
        let source = made.map_err(|e| {
            Failure::new(Code::EditRejected, e.message)
                .with(json!({ "document": params.document, "reason": e.code }))
        })?;
        Ok(json!({ "document": params.document, "source": source }))
    }

    /// The ranges of the draft that the task may replace, each with its text.
    pub(crate) fn ranges(&mut self, caller: &Actor, params: &DocumentRanges) -> Outcome<Value> {
        let source = self.readable(caller, &params.document, Some(&params.task))?;
        let scope = self
            .tasks
            .get(&params.task)?
            .allowed
            .scope(&params.document, false);
        // A style sheet has rules, and none of them is code to replace.
        let is_sheet = is_sheet(&self.document(&params.document)?.relative);
        let ranges = || {
            if is_sheet {
                Ok(Vec::new())
            } else {
                self.engine.ranges(&source, &scope)
            }
        };
        let found = guarded(ranges)?.map_err(|e| {
            Failure::new(Code::EditRejected, e.message)
                .with(json!({ "document": params.document, "reason": e.code }))
        })?;
        let ranges: Vec<_> = found
            .into_iter()
            .map(|handle| {
                let text = source.get(handle.range.start..handle.range.end);
                let mut view = json!(handle);
                view["text"] = json!(text);
                view
            })
            .collect();
        let revision = crate::workspace::revision(&source);
        Ok(json!({ "document": params.document, "revision": revision, "ranges": ranges }))
    }

    /// Shows the drafts to anyone. When the actor asks, the task becomes ready to commit.
    pub(crate) fn preview(&mut self, caller: &Actor, params: TaskPreview) -> Outcome<Value> {
        if self.tasks.get(&params.task)?.actor.id == caller.id {
            self.guard(caller, &params.task)?;
            if let Some(task) = self.tasks.get_mut(&params.task)
                && task.state == State::Editing
            {
                task.state = State::Previewed;
                self.announce_task(&params.task)?;
            }
        }
        self.drafts_view(&params.task)
    }

    /// The actor is done. The task keeps its files until the approver decides, even if the actor
    /// goes away meanwhile.
    pub(crate) fn submit(&mut self, caller: &Actor, params: TaskSubmit) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        if params.note.len() > NOTE_LIMIT {
            return Err(invalid("The note must have at most 8000 bytes."));
        }
        let task = self.tasks.get(&params.task)?;
        if task.actor.id == task.approver {
            return Err(invalid("Commit a task of your own."));
        }
        if task.step != params.step {
            return Err(
                Failure::new(Code::NotPreviewed, "The task has moved on since this step.")
                    .with(json!({ "step": task.step })),
            );
        }
        if task.changes().is_empty() {
            return Err(invalid("Nothing has changed. Roll the task back instead."));
        }
        if let Some(task) = self.tasks.get_mut(&params.task) {
            task.state = State::Submitted;
            task.note = params.note;
            task.asked = false;
            // Nobody waits for the answer any more.
            if let Some(open) = task.expansion.take() {
                task.decisions.insert(open.id, false);
            }
        }
        self.announce_task(&params.task)
    }

    /// The approver decides whether the code of the current step may run.
    pub(crate) fn resolve_execution(
        &mut self,
        caller: &Actor,
        params: &TaskExecutionResolve,
    ) -> Outcome<Value> {
        if self.tasks.get(&params.task)?.approver != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that began the task can let its code run.",
            ));
        }
        self.intact(&params.task)?;
        if params.approve && self.settings.execution == ExecutionPolicy::Never {
            return Err(Failure::new(
                Code::ExecutionDenied,
                "This server never runs the code of an AI session before it is committed.",
            ));
        }
        let task = self.tasks.get(&params.task)?;
        let open = matches!(task.execution(), Execution::Pending | Execution::Denied);
        if !open || task.step != params.step {
            return Err(Failure::new(
                Code::ExecutionNotPending,
                "This step does not wait for permission to run.",
            )
            .with(json!({ "step": task.step, "execution": task.execution() })));
        }
        if params.approve {
            task.expect_agreed(&params.acknowledge)?;
        }
        let documents: Vec<_> = task.drafts.keys().cloned().collect();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            if params.approve {
                task.agree(&params.acknowledge);
                task.allow_execution();
            } else {
                task.denied = true;
            }
        }
        if params.approve {
            self.announce_drafts(&params.task, documents.iter());
        }
        self.announce_task(&params.task)
    }

    /// Saves the step the caller has seen. Saved code runs in the development server, so a commit
    /// needs the same permission as a preview, and the approver's own commit gives it.
    pub(crate) fn commit(&mut self, caller: &Actor, params: TaskCommit) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        let approving = task.approver == caller.id && task.actor.id != caller.id;
        if approving {
            self.intact(&params.task)?;
        } else {
            self.guard(caller, &params.task)?;
        }
        let task = self.tasks.get(&params.task)?;
        let ready = match task.state {
            State::Submitted => true,
            State::Previewed => !approving,
            State::Editing => !approving && params.shown && caller.kind == SessionKind::Human,
            _ => false,
        };
        if !ready || task.step != params.step {
            let message = if approving && task.state == State::Submitted {
                "The draft has changed since. Look at it again before you save it."
            } else if approving {
                "The AI session has not submitted this step."
            } else {
                "Preview the current step before committing it."
            };
            return Err(Failure::new(Code::NotPreviewed, message)
                .with(json!({ "step": task.step, "state": task.state })));
        }
        let execution = task.execution();
        if execution == Execution::Denied {
            return Err(Failure::new(
                Code::ExecutionDenied,
                "The approver refused to run this code, and saving it would run it.",
            ));
        }
        if !approving && task.review {
            return Err(Failure::new(
                Code::ReviewRequired,
                "The approver commits this task. Submit it instead.",
            ));
        }
        if self.trusts() {
            // It ran already, without anybody being asked.
        } else if approving {
            task.expect_agreed(&params.acknowledge)?;
        } else if execution == Execution::Pending || !task.outstanding().is_empty() {
            return Err(Failure::new(
                Code::ExecutionPending,
                "Saving code runs it, which the approver has not allowed yet. Submit the task instead.",
            ));
        }
        if let Some(task) = self.tasks.get_mut(&params.task)
            && approving
        {
            task.agree(&params.acknowledge);
        }
        self.finish(&params.task)
    }

    /// Writes the drafts and ends the task. If the write fails the task stays as it was, unless
    /// the reason is an external change, which discards it.
    fn finish(&mut self, id: &str) -> Outcome<Value> {
        let task = self.tasks.get(id)?;
        let changes = task
            .drafts
            .iter()
            .map(|(document, draft)| Change {
                document: document.clone(),
                base_revision: draft.base_revision.clone(),
                after: draft.source.clone(),
            })
            .collect();
        let origin = json!({ "kind": "commit", "session": task.actor.id, "task": id });
        let extend = task.extend.clone();
        let agreed = task.agreed();
        let (summary, actor, owner, commands) = (
            task.summary.clone(),
            task.actor.clone(),
            task.approver.clone(),
            task.commands
                .iter()
                .chain(task.amended.commands())
                .cloned()
                .collect(),
        );
        let written = self.write(changes, origin, &actor)?;
        if let Some(task) = self.tasks.get_mut(id) {
            task.allow_execution();
        }
        self.close(id, State::Committed, None);
        let entry = Entry::new(
            summary,
            Some(id.to_owned()),
            actor,
            owner,
            commands,
            written,
        )
        .with_agreed(agreed);
        let entry = self.remember(entry, extend.as_deref());
        let task = self.tasks.get(id)?;
        let mut documents = Vec::new();
        for id in task.allowed.targets.keys() {
            if let Some(document) = self.documents.get(id) {
                documents.push(json!({ "document": id, "revision": document.revision }));
            }
        }
        Ok(json!({ "task": task.view(), "entry": entry, "documents": documents }))
    }

    /// Acquires the files, edits, commits and gives back what the session did not hold before.
    pub(crate) fn run_task(&mut self, caller: &Actor, mut params: TaskRun) -> Outcome<Value> {
        let Some(file) = params.create.take() else {
            return self.run_alone(caller, params);
        };
        if caller.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a person can add a file.",
            ));
        }
        // One that is there already, and the same, is not taken away again.
        let added = self.add_file(&file, false)?;
        let mut result = self.run_alone(caller, params);
        match &mut result {
            Ok(done) if added => {
                if let Some(entry) = done["entry"].as_str() {
                    self.with_file(entry, file);
                }
            }
            Err(_) if added => {
                self.take_file(&file, &caller.id);
            }
            _ => {}
        }
        result
    }

    fn run_alone(&mut self, caller: &Actor, params: TaskRun) -> Outcome<Value> {
        let documents: BTreeSet<_> = params.edits.iter().map(|e| e.document.clone()).collect();
        let acquire = LeaseAcquire {
            documents: documents.iter().cloned().collect(),
            ttl_ms: None,
        };
        let holds = |core: &Self, document: &String| {
            let lease = core.leases.get(document);
            lease.filter(|l| l.owner == caller.id).map(|l| LeaseGrant {
                document: document.clone(),
                token: l.token,
            })
        };
        let before: BTreeSet<_> = documents
            .iter()
            .filter(|d| holds(self, d).is_some())
            .cloned()
            .collect();
        self.acquire(caller, acquire)?;
        let leases = documents.iter().filter_map(|d| holds(self, d)).collect();
        let result = self.run_with(caller, params, leases);
        let leases: Vec<_> = documents
            .difference(&before)
            .filter_map(|d| holds(self, d))
            .collect();
        if !leases.is_empty() {
            self.release(caller, LeaseRelease { leases })?;
        }
        result
    }

    fn run_with(
        &mut self,
        caller: &Actor,
        params: TaskRun,
        leases: Vec<LeaseGrant>,
    ) -> Outcome<Value> {
        let operations: BTreeSet<_> = params.edits.iter().flat_map(Edit::operations).collect();
        let (code, imports) = asks(&params.edits);
        let begun = self.begin(
            caller,
            TaskBegin {
                summary: params.summary,
                actor: None,
                targets: leases.iter().map(|l| Target::whole(&l.document)).collect(),
                request: None,
                context: None,
                operations: operations.into_iter().collect(),
                code,
                imports,
                review: false,
                leases,
                settle: Settle::default(),
            },
        )?;
        let task = begun["task"]["id"].as_str().unwrap_or_default().to_owned();
        if let Some(begun) = Tasks::number(&task).and_then(|n| self.tasks.all.get_mut(&n)) {
            begun.extend = params.extend;
            begun.allowed.sheets = caller.kind == SessionKind::Human;
        }
        let batch = TaskBatch {
            task: task.clone(),
            edits: params.edits,
            from_base: true,
            dry_run: false,
            check: false,
        };
        let result = self.batch(caller, batch).and_then(|mut done| {
            let step = self.tasks.get(&task)?.step;
            let commit = TaskCommit {
                task: task.clone(),
                step,
                shown: true,
                acknowledge: Vec::new(),
            };
            let mut result = self.commit(caller, commit)?;
            result["files"] = done["files"].take();
            Ok(result)
        });
        if result.is_err() {
            self.close(&task, State::RolledBack, None);
        }
        result
    }

    pub(crate) fn rollback(&mut self, caller: &Actor, params: TaskRollback) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        let own = caller.id == task.actor.id || caller.id == task.approver;
        // Nobody may be locked out of a file, whatever became of the window that has its draft.
        let foreign = caller.kind == SessionKind::Human && task.delegated();
        if !own && !(foreign && params.force) {
            return Err(Failure::new(
                Code::Forbidden,
                if foreign {
                    "Another window answers for this draft. Send `force` to discard it anyway."
                } else {
                    "Only the actor and the approver can roll back a task."
                },
            ));
        }
        if !task.state.active() {
            if task.lost.is_empty() {
                return Err(task.closed());
            }
            // Nobody wants it back.
            return self.forget_lost(&params.task);
        }
        let answers = caller.id == task.actor.id && task.delegated() && !params.note.is_empty();
        if params.note.len() > NOTE_LIMIT {
            return Err(invalid("The note must have at most 8000 bytes."));
        }
        let reason = if answers {
            Some("answered")
        } else {
            (!own).then_some("discarded_elsewhere")
        };
        self.close(&params.task, State::RolledBack, reason);
        if let Some(task) = self.tasks.get_mut(&params.task).filter(|_| answers) {
            task.note = params.note;
            self.announce_task(&params.task)?;
        }
        Ok(json!({ "task": self.tasks.get(&params.task)?.view() }))
    }

    /// Ends a task, discards its drafts, and returns what the actor held for it.
    fn close(&mut self, id: &str, state: State, reason: Option<&str>) {
        let Some(task) = self.tasks.get_mut(id) else {
            return;
        };
        if !task.state.active() {
            return;
        }
        task.reached = task.capabilities();
        task.ended = Some((task.execution(), task.changes()));
        task.state = state;
        task.reason = reason.map(str::to_owned);
        task.expansion = None;
        let drafts = std::mem::take(&mut task.drafts);
        task.made.clear();
        let delegated = task.delegated();
        if delegated && state == State::Cancelled {
            self.keep_lost(id, &drafts);
        }
        let _ = self.announce_task(id);
        if delegated {
            for (document, draft) in drafts {
                self.hand_back(&document, draft.token, "task_ended");
            }
        }
    }

    /// Discards every draft based on this document, except those of the tasks in `spared`.
    pub(crate) fn cancel_tasks_on(&mut self, document: &str, reason: &str, spared: &[String]) {
        let ids: Vec<_> = self.tasks.on(document).map(|t| t.id.clone()).collect();
        for id in ids.into_iter().filter(|id| !spared.contains(id)) {
            self.close(&id, State::Cancelled, Some(reason));
        }
    }

    pub(crate) fn expand(&mut self, caller: &Actor, params: TaskExpand) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        let wanted = Permissions::new(
            params.targets,
            params.operations,
            params.code,
            params.imports,
        )?;
        for document in wanted.targets.keys() {
            self.document(document)?;
        }
        if wanted.targets.is_empty() && wanted.does_nothing() {
            return Err(invalid("Ask for a target, a kind of change or an import."));
        }
        if params.reason.is_empty() || params.reason.len() > 2_000 {
            return Err(invalid("The reason must have 1 to 2000 bytes."));
        }
        // An answer holds until the approver asks for something else.
        let same = |e: &&Expansion| e.reason == params.reason && e.wanted.view() == wanted.view();
        let task = self.tasks.get(&params.task)?;
        let mut known = task.answered.iter().chain(&task.expansion);
        if let Some(known) = known.find(same) {
            return Ok(json!({ "task": task.view(), "expansion": known.id }));
        }
        let mut id = String::new();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            if task.expansion.is_some() {
                return Err(Failure::new(
                    Code::ExpansionPending,
                    "An earlier request has not been answered yet.",
                ));
            }
            id = format!("{}-e{}", task.id, task.decisions.len() + 1);
            task.expansion = Some(Expansion {
                id: id.clone(),
                wanted,
                reason: params.reason,
            });
        }
        let mut done = self.announce_task(&params.task)?;
        done["expansion"] = json!(id);
        Ok(done)
    }

    pub(crate) fn resolve(&mut self, caller: &Actor, params: TaskResolve) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        if task.approver != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that began the task can change its scope.",
            ));
        }
        let actor = task.actor.id.clone();
        let wanted = match &task.expansion {
            Some(expansion) if expansion.id == params.expansion => expansion.wanted.clone(),
            _ => {
                return Err(Failure::new(
                    Code::ExpansionNotFound,
                    "This request is not waiting for an answer.",
                ));
            }
        };
        let mut drafts = Vec::new();
        if !params.leases.is_empty() {
            let documents = grants(&params.leases)?;
            let asked = documents.iter().all(|d| wanted.targets.contains_key(d));
            if !params.approve || !asked || actor == caller.id {
                return Err(invalid(
                    "Leases go with the approval of the documents they are for.",
                ));
            }
            for document in &documents {
                self.sync(document)?;
            }
            // The sync may have ended the task.
            if self.tasks.get(&params.task)?.expansion.is_none() {
                return Err(self.tasks.get(&params.task)?.closed());
            }
            self.hand_over(caller, &actor, &params.leases, None, Settle::Commit)?;
            for document in documents {
                let draft = self.draft(&document)?;
                drafts.push((document, draft));
            }
        }
        if let Some(task) = self.tasks.get_mut(&params.task) {
            task.answered.extend(task.expansion.take());
            task.decisions.insert(params.expansion, params.approve);
            if params.approve {
                task.allowed.merge(wanted);
                task.drafts.extend(drafts);
            }
        }
        self.announce_task(&params.task)
    }

    /// Adds approved files to the transaction once the actor holds their leases.
    pub(crate) fn attach(&mut self, caller: &Actor, params: TaskAttach) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        let documents = grants(&params.leases)?;
        for document in &documents {
            self.sync(document)?;
        }
        let task = self.tasks.get(&params.task)?;
        for grant in &params.leases {
            if !task.allowed.targets.contains_key(&grant.document) {
                return Err(Failure::new(
                    Code::OutOfScope,
                    "The task does not include this document.",
                )
                .with(json!({ "document": grant.document })));
            }
            self.leases.check(&caller.id, grant)?;
            self.expect_idle(&grant.document)?;
        }
        let mut drafts = Vec::new();
        for document in documents {
            let draft = self.draft(&document)?;
            drafts.push((document, draft));
        }
        if let Some(task) = self.tasks.get_mut(&params.task) {
            task.drafts.extend(drafts);
        }
        self.announce_task(&params.task)
    }
}

fn at(failure: Failure, index: usize) -> Failure {
    let mut details = failure.details.clone().unwrap_or_else(|| json!({}));
    details["index"] = json!(index);
    failure.with(details)
}
