//! Tasks: a scope someone granted, and the in-memory transaction that stays inside it.
//!
//! A human session begins every task, for itself or for an AI session, and is the only one who
//! can widen its scope. The files on disk do not change before the commit.

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;
use serde_json::{Value, json};

use crate::documents::{Change, check_size};
use crate::engine_api::{DesignCommand, guarded, leaves};
use crate::error::{Code, Failure, Outcome};
use crate::history::Entry;
use crate::leases::grants;
use crate::preview::Working;
use crate::protocol::{
    Edit, LeaseGrant, Operation, SessionKind, Settle, Target, TaskAttach, TaskBatch, TaskBegin,
    TaskCommit, TaskExpand, TaskPreview, TaskResolve, TaskRollback,
};
use crate::studio::{Actor, Core};

/// How many finished tasks can still be looked up.
const CLOSED_LIMIT: usize = 100;
const BATCH_LIMIT: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Editing,
    Previewed,
    Committed,
    RolledBack,
    Cancelled,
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
}

impl State {
    fn active(self) -> bool {
        matches!(self, State::Editing | State::Previewed)
    }
}

/// `None` allows the whole file.
type Components = Option<BTreeSet<String>>;

/// The working copy of one file. It exists only while the task holds the file's lease.
struct Draft {
    token: u64,
    base_revision: String,
    base: String,
    revision: String,
    source: String,
}

struct Expansion {
    id: String,
    targets: BTreeMap<String, Components>,
    operations: BTreeSet<Operation>,
    reason: String,
}

pub struct Task {
    id: String,
    summary: String,
    actor: String,
    approver: String,
    targets: BTreeMap<String, Components>,
    operations: BTreeSet<Operation>,
    state: State,
    reason: Option<String>,
    /// Counts the changes to the drafts. A commit names the step that was previewed.
    step: u64,
    drafts: BTreeMap<String, Draft>,
    commands: Vec<Value>,
    expansion: Option<Expansion>,
    decisions: BTreeMap<String, bool>,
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

    fn get(&self, id: &str) -> Outcome<&Task> {
        Self::number(id)
            .and_then(|n| self.all.get(&n))
            .ok_or_else(|| Failure::new(Code::TaskNotFound, "There is no such task."))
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

    fn on<'a>(&'a self, document: &'a str) -> impl Iterator<Item = &'a Task> {
        self.all
            .values()
            .filter(move |t| t.state.active() && t.drafts.contains_key(document))
    }

    /// The draft of the document, if a task has one.
    pub fn working(&self, document: &str) -> Option<Working<'_>> {
        let mut active = self.all.values().filter(|t| t.state.active());
        active.find_map(|task| {
            let draft = task.drafts.get(document)?;
            Some(Working {
                revision: &draft.revision,
                source: &draft.source,
                task: Some((&task.id, task.step)),
            })
        })
    }

    pub fn views(&self) -> Vec<Value> {
        self.all
            .values()
            .map(|task| {
                let mut view = task.view();
                view["drafts"] = task.changed_drafts(|_| true);
                view
            })
            .collect()
    }

    /// Whether the session works on a task that allows this document.
    pub fn targeted(&self, session: &str, document: &str) -> bool {
        self.all
            .values()
            .any(|t| t.state.active() && t.actor == session && t.targets.contains_key(document))
    }
}

fn target_views(targets: &BTreeMap<String, Components>) -> Vec<Value> {
    targets
        .iter()
        .map(|(document, components)| json!({ "document": document, "components": components }))
        .collect()
}

impl Task {
    fn view(&self) -> Value {
        json!({
            "id": self.id,
            "summary": self.summary,
            "actor": self.actor,
            "approver": self.approver,
            "targets": target_views(&self.targets),
            "attached": self.drafts.keys().collect::<Vec<_>>(),
            "operations": self.operations,
            "state": self.state,
            "reason": self.reason,
            "step": self.step,
            "expansion": self.expansion.as_ref().map(|e| json!({
                "id": e.id,
                "targets": target_views(&e.targets),
                "operations": e.operations,
                "reason": e.reason,
            })),
            "decisions": self.decisions,
        })
    }

    fn changed_drafts(&self, wanted: impl Fn(&str) -> bool) -> Value {
        self.drafts
            .iter()
            .filter(|(document, draft)| draft.revision != draft.base_revision && wanted(document))
            .map(|(document, draft)| {
                json!({
                    "document": document,
                    "baseRevision": draft.base_revision,
                    "revision": draft.revision,
                    "source": draft.source,
                })
            })
            .collect()
    }
}

/// What a command does, or none for one that is not an edit by itself.
fn operation(command: &DesignCommand) -> Option<Operation> {
    Some(match command {
        DesignCommand::Set { .. } => Operation::Set,
        DesignCommand::Unset { .. } => Operation::Unset,
        DesignCommand::Insert { .. } => Operation::Insert,
        DesignCommand::Move { .. } => Operation::Move,
        DesignCommand::Reparent { .. } => Operation::Reparent,
        DesignCommand::Wrap { .. } => Operation::Wrap,
        DesignCommand::Unwrap { .. } => Operation::Unwrap,
        DesignCommand::Retag { .. } => Operation::Retag,
        DesignCommand::Paste { .. } => Operation::Paste,
        DesignCommand::Duplicate { .. } => Operation::Duplicate,
        DesignCommand::Remove { .. } => Operation::Remove,
        DesignCommand::Batch { .. } | DesignCommand::Undo | DesignCommand::Redo => return None,
    })
}

fn invalid(message: &str) -> Failure {
    Failure::new(Code::InvalidRequest, message)
}

fn scope(targets: Vec<Target>) -> Outcome<BTreeMap<String, Components>> {
    let given = targets.len();
    let mut map = BTreeMap::new();
    for target in targets {
        let components = match target.components {
            Some(names) if names.is_empty() => {
                return Err(invalid(
                    "Name a component, or omit components for the file.",
                ));
            }
            names => names.map(BTreeSet::from_iter),
        };
        map.insert(target.document, components);
    }
    if map.len() != given {
        return Err(invalid("Name each target document only once."));
    }
    Ok(map)
}

impl Core {
    fn announce_task(&mut self, id: &str) -> Outcome<Value> {
        let view = self.tasks.get(id)?.view();
        self.emit("task.changed", json!({ "task": view.clone() }));
        Ok(json!({ "task": view }))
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
        let targets = scope(params.targets)?;
        let operations = BTreeSet::from_iter(params.operations);
        if operations.is_empty() {
            return Err(invalid("Allow at least one operation."));
        }
        let documents = grants(&params.leases)?;
        for document in targets.keys() {
            self.sync(document)?;
        }
        if !documents.iter().eq(targets.keys()) {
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
        let id = self.tasks.insert(|id| Task {
            id,
            summary: params.summary,
            actor,
            approver: caller.id.clone(),
            targets,
            operations,
            state: State::Editing,
            reason: None,
            step: 0,
            drafts,
            commands: Vec::new(),
            expansion: None,
            decisions: BTreeMap::new(),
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

    /// Everything that must hold before the actor touches its task: the task is open, it is the
    /// caller's, every lease is the one the drafts were made under, and the base is current.
    fn guard(&mut self, caller: &Actor, id: &str) -> Outcome<()> {
        let documents: Vec<_> = self.tasks.get(id)?.drafts.keys().cloned().collect();
        for document in documents {
            // Discards the task if the file changed outside.
            let _ = self.sync(&document);
        }
        let task = self.tasks.get(id)?;
        if task.actor != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "This task belongs to another session.",
            ));
        }
        if !task.state.active() {
            return Err(
                Failure::new(Code::TaskClosed, "This task has already ended.")
                    .with(json!({ "state": task.state, "reason": task.reason })),
            );
        }
        for (document, draft) in &task.drafts {
            let grant = LeaseGrant {
                document: document.clone(),
                token: draft.token,
            };
            self.leases.check(&task.actor, &grant)?;
            self.expect(document, &draft.base_revision)?;
        }
        Ok(())
    }

    /// Checks one edit against the scope and the draft it was made for.
    fn permit(&self, task: &Task, edit: &Edit, from_base: bool) -> Outcome<()> {
        let details = json!({ "document": edit.document });
        for command in leaves(&edit.command) {
            let operation = operation(command);
            if !operation.is_some_and(|o| task.operations.contains(&o)) {
                return Err(Failure::new(
                    Code::OperationDenied,
                    "The task does not allow this operation.",
                )
                .with(json!({ "operation": operation })));
            }
        }
        let Some(components) = task.targets.get(&edit.document) else {
            return Err(
                Failure::new(Code::OutOfScope, "The task does not include this document.")
                    .with(details),
            );
        };
        let Some(draft) = task.drafts.get(&edit.document) else {
            return Err(Failure::new(
                Code::LeaseRequired,
                "Acquire the lease of this document and attach it to the task first.",
            )
            .with(details));
        };
        let (revision, source) = draft.start(from_base);
        if revision != edit.revision {
            return Err(Failure::new(
                Code::RevisionConflict,
                "The edit was made for another version of the draft.",
            )
            .with(json!({ "document": edit.document, "revision": revision })));
        }
        if let Some(allowed) = components {
            let changed = guarded(|| self.engine.components(source, &edit.command))?
                .map_err(|e| Failure::new(Code::OutOfScope, e.to_string()))?;
            if changed.is_empty() || !changed.iter().all(|name| allowed.contains(name)) {
                return Err(Failure::new(
                    Code::OutOfScope,
                    "The task does not include this component.",
                )
                .with(json!({ "document": edit.document, "components": changed })));
            }
        }
        Ok(())
    }

    /// Applies all edits or none. Every edit is checked and computed before a draft changes.
    pub(crate) fn batch(&mut self, caller: &Actor, params: TaskBatch) -> Outcome<Value> {
        let count: usize = params.edits.iter().map(|e| leaves(&e.command).len()).sum();
        if count == 0 || count > BATCH_LIMIT {
            return Err(invalid("A batch must have 1 to 200 edits."));
        }
        self.guard(caller, &params.task)?;
        let task = self.tasks.get(&params.task)?;
        let mut grouped: BTreeMap<&str, (Vec<usize>, Vec<DesignCommand>)> = BTreeMap::new();
        for (index, edit) in params.edits.iter().enumerate() {
            self.permit(task, edit, params.from_base)
                .map_err(|f| at(f, index))?;
            let (indices, commands) = grouped.entry(&edit.document).or_default();
            indices.push(index);
            commands.push(edit.command.clone());
        }
        let mut results = Vec::new();
        for (document, (indices, commands)) in &grouped {
            let Some(draft) = task.drafts.get(*document) else {
                continue;
            };
            let (_, start) = draft.start(params.from_base);
            let batch =
                guarded(|| self.engine.apply_batch(start, commands))?.map_err(|failed| {
                    let index = indices.get(failed.index).copied().unwrap_or(indices[0]);
                    let reason = json!({ "document": document, "reason": failed.error.code });
                    let failure = Failure::new(Code::EditRejected, failed.error.message);
                    at(failure.with(reason), index)
                })?;
            check_size(batch.source.len())?;
            let path = &self.document(document)?.relative;
            let model = self.model(&batch.source, path)?;
            results.push(((*document).to_owned(), batch, model));
        }

        let mut files = Vec::new();
        let mut changed = BTreeSet::new();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            for (document, batch, model) in results {
                let Some(draft) = task.drafts.get_mut(&document) else {
                    continue;
                };
                if draft.source != batch.source {
                    draft.revision = crate::workspace::revision(&batch.source);
                    draft.source = batch.source;
                    changed.insert(document.clone());
                }
                files.push(json!({
                    "document": document,
                    "revision": draft.revision,
                    "source": draft.source,
                    "model": model,
                    "nodes": batch.nodes,
                }));
            }
            if !changed.is_empty() {
                task.step += 1;
                task.state = State::Editing;
                if params.from_base {
                    let replaced =
                        |c: &Value| params.edits.iter().any(|e| c["document"] == e.document);
                    task.commands.retain(|c| !replaced(c));
                }
                task.commands.extend(params.edits.iter().map(|e| json!(e)));
            }
        }
        let task = self.tasks.get(&params.task)?;
        let (view, step) = (task.view(), task.step);
        if !changed.is_empty() {
            // A draft that returned to its base has to be announced too, so list it in full.
            let drafts: Vec<_> = files
                .iter()
                .filter(|f| changed.contains(f["document"].as_str().unwrap_or_default()))
                .map(|f| {
                    json!({
                        "document": f["document"],
                        "revision": f["revision"],
                        "source": f["source"],
                    })
                })
                .collect();
            let data = json!({ "task": params.task, "step": step, "drafts": drafts });
            self.emit("task.draft", data);
        }
        Ok(json!({ "task": view, "files": files }))
    }

    /// Shows the drafts to anyone. When the actor asks, the task becomes ready to commit.
    pub(crate) fn preview(&mut self, caller: &Actor, params: TaskPreview) -> Outcome<Value> {
        if self.tasks.get(&params.task)?.actor == caller.id {
            self.guard(caller, &params.task)?;
            if let Some(task) = self.tasks.get_mut(&params.task)
                && task.state == State::Editing
            {
                task.state = State::Previewed;
                self.announce_task(&params.task)?;
            }
        }
        let task = self.tasks.get(&params.task)?;
        let mut files = Vec::new();
        for (document, draft) in &task.drafts {
            let path = &self.document(document)?.relative;
            files.push(json!({
                "document": document,
                "path": path,
                "baseRevision": draft.base_revision,
                "baseSource": draft.base,
                "revision": draft.revision,
                "source": draft.source,
                "model": self.model(&draft.source, path)?,
            }));
        }
        Ok(json!({
            "task": task.view(),
            "files": files,
            "commands": task.commands,
        }))
    }

    pub(crate) fn commit(&mut self, caller: &Actor, params: TaskCommit) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        let task = self.tasks.get(&params.task)?;
        if task.state != State::Previewed || task.step != params.step {
            return Err(Failure::new(
                Code::NotPreviewed,
                "Preview the current step before committing it.",
            )
            .with(json!({ "step": task.step })));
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
        let origin = json!({ "kind": "commit", "session": task.actor, "task": id });
        let (summary, actor, commands) = (
            task.summary.clone(),
            task.actor.clone(),
            task.commands.clone(),
        );
        let written = self.write(changes, origin)?;
        self.close(id, State::Committed, None);
        let entry = self.remember(Entry::new(
            summary,
            Some(id.to_owned()),
            actor,
            commands,
            written,
        ));
        let task = self.tasks.get(id)?;
        let mut documents = Vec::new();
        for id in task.targets.keys() {
            if let Some(document) = self.documents.get(id) {
                documents.push(json!({ "document": id, "revision": document.revision }));
            }
        }
        Ok(json!({ "task": task.view(), "entry": entry, "documents": documents }))
    }

    pub(crate) fn rollback(&mut self, caller: &Actor, params: TaskRollback) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        if caller.id != task.actor && caller.id != task.approver {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the actor and the approver can roll back a task.",
            ));
        }
        if !task.state.active() {
            return Err(
                Failure::new(Code::TaskClosed, "This task has already ended.")
                    .with(json!({ "state": task.state, "reason": task.reason })),
            );
        }
        self.close(&params.task, State::RolledBack, None);
        Ok(json!({ "task": self.tasks.get(&params.task)?.view() }))
    }

    /// Ends a task, discards its drafts, and returns what the actor held for it.
    fn close(&mut self, id: &str, state: State, reason: Option<&str>) {
        let Some(task) = self.tasks.get_mut(id) else {
            return;
        };
        task.state = state;
        task.reason = reason.map(str::to_owned);
        task.expansion = None;
        let drafts = std::mem::take(&mut task.drafts);
        let delegated = task.actor != task.approver;
        let _ = self.announce_task(id);
        if delegated {
            for (document, draft) in drafts {
                self.hand_back(&document, draft.token, "task_ended");
            }
        }
    }

    /// Discards every draft based on this document.
    pub(crate) fn cancel_tasks_on(&mut self, document: &str, reason: &str) {
        let ids: Vec<_> = self.tasks.on(document).map(|t| t.id.clone()).collect();
        for id in ids {
            self.close(&id, State::Cancelled, Some(reason));
        }
    }

    pub(crate) fn expand(&mut self, caller: &Actor, params: TaskExpand) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        let targets = scope(params.targets)?;
        for document in targets.keys() {
            self.document(document)?;
        }
        let operations = BTreeSet::from_iter(params.operations);
        if targets.is_empty() && operations.is_empty() {
            return Err(invalid("Ask for a target or an operation."));
        }
        if params.reason.is_empty() || params.reason.len() > 2_000 {
            return Err(invalid("The reason must have 1 to 2000 bytes."));
        }
        if let Some(task) = self.tasks.get_mut(&params.task) {
            if task.expansion.is_some() {
                return Err(Failure::new(
                    Code::ExpansionPending,
                    "An earlier request has not been answered yet.",
                ));
            }
            task.expansion = Some(Expansion {
                id: format!("{}-e{}", task.id, task.decisions.len() + 1),
                targets,
                operations,
                reason: params.reason,
            });
        }
        self.announce_task(&params.task)
    }

    pub(crate) fn resolve(&mut self, caller: &Actor, params: TaskResolve) -> Outcome<Value> {
        if self.tasks.get(&params.task)?.approver != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that began the task can change its scope.",
            ));
        }
        if let Some(task) = self.tasks.get_mut(&params.task) {
            let Some(expansion) = task.expansion.take_if(|e| e.id == params.expansion) else {
                return Err(Failure::new(
                    Code::ExpansionNotFound,
                    "This request is not waiting for an answer.",
                ));
            };
            task.decisions.insert(expansion.id, params.approve);
            if params.approve {
                task.operations.extend(expansion.operations);
                for (document, components) in expansion.targets {
                    match (task.targets.get_mut(&document), components) {
                        (Some(Some(allowed)), Some(more)) => allowed.extend(more),
                        // The whole file includes every component.
                        (Some(None), _) => {}
                        (_, components) => {
                            task.targets.insert(document, components);
                        }
                    }
                }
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
            if !task.targets.contains_key(&grant.document) {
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
