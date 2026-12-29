//! Edits that the approver makes by hand in a draft that waits for review.
//!
//! They become part of the draft, so a commit keeps them and a rollback takes them back with the
//! rest. Until the AI session goes on with the draft, each is a step of its own to undo.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{BATCH_LIMIT, Draft, Execution, Permissions, State, Task, asks, invalid};
use crate::documents::check_size;
use crate::engine_api::{ChangeSummary, Engine, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::merge::laid_out_like;
use crate::protocol::{Edit, Target, TaskAmend, TaskAmendStep};
use crate::studio::{Actor, Core};

/// Each step holds a whole version of a file.
const STEP_LIMIT: usize = 100;

/// A version of a draft.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Version {
    pub revision: String,
    pub source: String,
    pub changes: Option<ChangeSummary>,
}

impl Version {
    pub(super) fn of(draft: &Draft) -> Self {
        Self {
            revision: draft.revision.clone(),
            source: draft.source.clone(),
            changes: draft.changes.clone(),
        }
    }
}

/// One edit by hand.
#[derive(Serialize, Deserialize)]
pub(super) struct Step {
    summary: String,
    pub document: String,
    /// Further positions of the same drag replace this step.
    gesture: Option<String>,
    /// The draft without this step, or with it if the step is undone.
    pub other: Version,
    commands: Vec<Value>,
    /// What could be redone before this step, in case its drag is cancelled.
    undone: Vec<Step>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Amendments {
    pub done: Vec<Step>,
    pub undone: Vec<Step>,
}

impl Amendments {
    pub(super) fn view(&self) -> Value {
        let names = |steps: &[Step]| steps.iter().map(|s| json!(s.summary)).collect::<Vec<_>>();
        json!({ "done": names(&self.done), "undone": names(&self.undone) })
    }

    pub(super) fn commands(&self) -> impl Iterator<Item = &Value> {
        self.done.iter().flat_map(|s| &s.commands)
    }

    /// Makes the steps a part of the draft like any other. Later edits build on them.
    pub(super) fn settle(&mut self) -> Vec<Value> {
        self.undone.clear();
        let done = std::mem::take(&mut self.done);
        done.into_iter().flat_map(|s| s.commands).collect()
    }

    /// The bytes of the versions it holds.
    pub(super) fn bytes(&self) -> usize {
        let steps = self.done.iter().chain(&self.undone);
        steps.map(|s| s.other.source.len()).sum()
    }

    /// Whether there is a step in this document to undo or to do again.
    pub(super) fn touch(&self, document: &str) -> bool {
        let mut steps = self.done.iter().chain(&self.undone);
        steps.any(|s| s.document == document)
    }

    fn drags(&self, gesture: Option<&String>) -> bool {
        gesture.is_some() && self.done.last().and_then(|s| s.gesture.as_ref()) == gesture
    }
}

impl Task {
    /// Puts a version in the place of the one a document has, which it returns.
    fn swap(&mut self, document: &str, version: Version) -> Option<Version> {
        let draft = self.drafts.get_mut(document)?;
        let before = Version::of(draft);
        draft.revision = version.revision;
        draft.source = version.source;
        draft.changes = version.changes;
        self.step += 1;
        Some(before)
    }

    /// Takes back the last step by hand. A cancelled drag leaves nothing to redo.
    fn undo_by_hand(&mut self, cancel: bool) -> Option<String> {
        let mut step = self.amended.done.pop()?;
        step.other = self.swap(&step.document, step.other)?;
        let document = step.document.clone();
        if cancel {
            self.amended.undone = step.undone;
        } else {
            step.gesture = None;
            self.amended.undone.push(step);
        }
        Some(document)
    }

    fn redo_by_hand(&mut self) -> Option<String> {
        let mut step = self.amended.undone.pop()?;
        step.other = self.swap(&step.document, step.other)?;
        let document = step.document.clone();
        self.amended.done.push(step);
        Some(document)
    }
}

/// Leaves out where everything is in the source.
fn forget_places(model: &mut Value) {
    match model {
        Value::Object(fields) => {
            for name in ["revision", "start", "end", "openingEnd", "line", "reason"] {
                fields.remove(name);
            }
            fields.values_mut().for_each(forget_places);
        }
        Value::Array(items) => items.iter_mut().for_each(forget_places),
        _ => {}
    }
}

impl Core {
    /// Everything that must hold before a person changes a draft that waits for them.
    fn amendable(&mut self, caller: &Actor, id: &str) -> Outcome<&mut Task> {
        let task = self.tasks.get(id)?;
        if task.approver != caller.id || task.actor.id == caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that reviews a draft can change it by hand.",
            ));
        }
        self.intact(id)?;
        let task = self.tasks.get(id)?;
        if task.state != State::Submitted {
            return Err(Failure::new(
                Code::DocumentBusy,
                "The AI session still works on this draft.",
            )
            .with(json!({ "task": id, "state": task.state })));
        }
        match task.execution() {
            // The person sees an earlier version than the one the edit would change.
            Execution::Pending => Err(Failure::new(
                Code::ExecutionPending,
                "Decide first whether the new code may run.",
            )),
            Execution::Denied => Err(Failure::new(
                Code::ExecutionDenied,
                "The screen does not show this draft, because its code may not run.",
            )),
            _ => self
                .tasks
                .get_mut(id)
                .ok_or_else(|| Failure::new(Code::TaskNotFound, "There is no such task.")),
        }
    }

    /// Whether two versions of a file have the same layers with the same values.
    fn says_the_same(
        &self,
        engine: Option<&Arc<dyn Engine>>,
        versions: [&str; 2],
        path: &str,
    ) -> Outcome<bool> {
        let [mut one, mut other] = [
            self.model_beside(engine, versions[0], path)?,
            self.model_beside(engine, versions[1], path)?,
        ];
        forget_places(&mut one);
        forget_places(&mut other);
        Ok(one == other)
    }

    /// Changes one file of a submitted draft by hand, as one step.
    pub(crate) fn amend(&mut self, caller: &Actor, params: TaskAmend) -> Outcome<Value> {
        let count: usize = params.edits.iter().map(Edit::size).sum();
        if count == 0 || count > BATCH_LIMIT {
            return Err(invalid("An edit must have 1 to 200 commands."));
        }
        if params.summary.is_empty() || params.summary.len() > 2_000 {
            return Err(invalid("The summary must have 1 to 2000 bytes."));
        }
        let document = params.edits[0].document.clone();
        if params.edits.iter().any(|e| e.document != document) {
            return Err(invalid("Change one file at a time."));
        }
        self.amendable(caller, &params.task)?;

        let task = self.tasks.get(&params.task)?;
        let replaces = task.amended.drags(params.gesture.as_ref());
        let draft = task.drafts.get(&document).ok_or_else(|| {
            Failure::new(
                Code::OutOfScope,
                "This draft does not include the document.",
            )
            .with(json!({ "document": document }))
        })?;
        let start = match task.amended.done.last() {
            Some(step) if replaces => step.other.clone(),
            _ => Version::of(draft),
        };
        if params.edits.iter().any(|e| e.revision != start.revision) {
            return Err(Failure::new(
                Code::RevisionConflict,
                "The edit was made for another version of the draft.",
            )
            .with(json!({ "document": document, "revision": start.revision })));
        }
        let (code, imports) = asks(&params.edits);
        let operations = params.edits.iter().flat_map(Edit::operations).collect();
        let whole = vec![Target::whole(&document)];
        let allowed = Permissions::new(whole, operations, code, imports)?;
        let design = params.edits.iter().all(|e| e.code().is_none());
        let commands: Vec<_> = params.edits.iter().map(|e| e.command.clone()).collect();
        let path = &self.document(&document)?.relative;
        let scope = allowed.scope(&document, design);
        let beside = self.beside((&start.source, path), task.changed())?;
        let engine = beside.as_ref().unwrap_or(&self.engine);
        let mut edited =
            guarded(|| engine.edit(&start.source, path, &scope, &commands))?.map_err(|failed| {
                Failure::new(Code::EditRejected, failed.error.message).with(json!({
                    "document": document,
                    "reason": failed.error.code,
                    "index": failed.index,
                }))
            })?;
        // The draft can lay out what is around a change anew, and goes back to the file from there.
        if let Some(source) = laid_out_like(&draft.base, &edited.source)
            && self.says_the_same(beside.as_ref(), [&edited.source, &source], path)?
        {
            edited.source = source;
        }
        check_size(edited.source.len())?;
        let versions = (start.source.as_str(), edited.source.as_str());
        self.expect_no_circle(&document, versions, !design, &|id| {
            Some(task.drafts.get(id)?.source.as_str())
        })?;
        let beside = self.beside((&edited.source, path), task.changed())?;
        let model = self.model_beside(beside.as_ref(), &edited.source, path)?;
        let changes = guarded(|| self.engine.summarize(&draft.base, &edited.source, path))?;
        let revision = crate::workspace::revision(&edited.source);
        let file = json!({
            "document": document,
            "revision": revision,
            "source": edited.source,
            "model": model,
            "nodes": edited.nodes,
            "summary": edited.summary,
        });

        let reached = self.reach(&draft.base, &edited.source, path)?;
        let known: Vec<_> = draft.reached.grants().cloned().collect();

        if let Some(task) = self.tasks.get_mut(&params.task) {
            // A person who writes an address agrees to it.
            let own = reached.grants().filter(|g| !known.contains(g)).cloned();
            task.acknowledged.extend(own);
            let undone = if replaces {
                // The earlier position goes, and with it the step.
                let redo = task.amended.done.pop().map(|s| s.undone);
                redo.unwrap_or_default()
            } else {
                Vec::new()
            };
            let next = Version {
                revision,
                source: edited.source,
                changes,
            };
            let changed = next.source != start.source;
            task.swap(&document, next);
            if changed {
                let undone = if replaces {
                    undone
                } else {
                    std::mem::take(&mut task.amended.undone)
                };
                task.amended.done.push(Step {
                    summary: params.summary,
                    document: document.clone(),
                    gesture: params.gesture,
                    other: start,
                    commands: params.edits.iter().map(|e| json!(e)).collect(),
                    undone,
                });
                if task.amended.done.len() > STEP_LIMIT {
                    let first = task.amended.done.remove(0);
                    task.commands.extend(first.commands);
                }
            } else if replaces {
                task.amended.undone = undone;
            }
        }
        self.assess(&params.task)?;
        self.announce_drafts(&params.task, std::iter::once(&document));
        let view = self.tasks.get(&params.task)?.view();
        Ok(json!({ "task": view, "files": [file], "applied": true }))
    }

    /// Takes back the last step by hand, or only the drag that is named.
    pub(crate) fn amend_undo(&mut self, caller: &Actor, params: &TaskAmendStep) -> Outcome<Value> {
        let task = self.amendable(caller, &params.task)?;
        let cancel = params.gesture.is_some();
        let changed = if cancel && !task.amended.drags(params.gesture.as_ref()) {
            None
        } else {
            task.undo_by_hand(cancel)
        };
        self.amended(&params.task, changed)
    }

    pub(crate) fn amend_redo(&mut self, caller: &Actor, params: &TaskAmendStep) -> Outcome<Value> {
        let changed = self.amendable(caller, &params.task)?.redo_by_hand();
        self.amended(&params.task, changed)
    }

    fn amended(&mut self, id: &str, changed: Option<String>) -> Outcome<Value> {
        self.assess(id)?;
        self.announce_drafts(id, changed.iter());
        Ok(json!({ "task": self.tasks.get(id)?.view() }))
    }
}
