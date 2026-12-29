//! Taking back the last edits of an AI session in its own draft.
//!
//! Every batch that changed something is a step. What the approver changed by hand since stays, if
//! it is about something else.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::amend::Version;
use super::{Draft, State, Task, invalid};
use crate::engine_api::guarded;
use crate::error::{Code, Failure, Outcome};
use crate::protocol::TaskUndo;
use crate::studio::{Actor, Core};
use crate::workspace::revision;

/// Each step holds two versions of a file.
const STEP_LIMIT: usize = 100;
const BYTES_LIMIT: usize = 4 * 1024 * 1024;

/// What a step did to one file.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Turned {
    pub before: Version,
    pub after: Version,
    /// Whether the version before has code of an AI session, and whether that could not run then.
    code: bool,
    held: bool,
}

impl Turned {
    pub(super) fn of(before: &Draft, after: &Draft) -> Self {
        Self {
            before: Version::of(before),
            after: Version::of(after),
            code: before.code,
            held: before.shown.is_some(),
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Made {
    pub files: BTreeMap<String, Turned>,
    commands: Vec<Value>,
}

impl Made {
    fn bytes(&self) -> usize {
        let files = self.files.values();
        files
            .map(|f| f.before.source.len() + f.after.source.len())
            .sum()
    }

    fn view(&self) -> Value {
        json!({ "documents": self.files.keys().collect::<Vec<_>>(), "commands": self.commands })
    }
}

impl Task {
    pub(super) fn remember_step(&mut self, files: BTreeMap<String, Turned>, commands: Vec<Value>) {
        self.made.push(Made { files, commands });
        let mut bytes: usize = self.made.iter().map(Made::bytes).sum();
        while self.made.len() > STEP_LIMIT || (bytes > BYTES_LIMIT && self.made.len() > 1) {
            bytes -= self.made.remove(0).bytes();
        }
    }

    /// The edits that `task.undo` can take back, oldest first.
    pub(super) fn steps_view(&self) -> Vec<Value> {
        self.made.iter().map(Made::view).collect()
    }

    /// Takes the commands of a step off the list of the task.
    fn forget_commands(&mut self, commands: &[Value]) {
        let mut windows = self.commands.windows(commands.len().max(1));
        if let Some(at) = windows.rposition(|w| w == commands) {
            self.commands.drain(at..at + commands.len());
        }
    }
}

impl Core {
    /// Takes back the last steps of the caller in a draft, all that were asked for or none.
    pub(crate) fn undo_steps(&mut self, caller: &Actor, params: &TaskUndo) -> Outcome<Value> {
        self.guard(caller, &params.task)?;
        let task = self.tasks.get(&params.task)?;
        if params.steps == 0 {
            return Err(invalid("Take back at least one step."));
        }
        let there = task.made.len();
        let Some(kept) = there.checked_sub(params.steps) else {
            return Err(Failure::new(
                Code::HistoryConflict,
                if there == 0 {
                    "There is no edit in this draft to take back.".to_owned()
                } else {
                    format!("Only the last {there} edits of this draft can be taken back.")
                },
            )
            .with(json!({ "steps": there })));
        };
        let mut drafts: BTreeMap<String, Draft> = BTreeMap::new();
        for made in task.made[kept..].iter().rev() {
            for (document, turned) in &made.files {
                let draft = drafts.get(document).or_else(|| task.drafts.get(document));
                let Some(draft) = draft else { continue };
                let next = self.without(document, draft, turned)?;
                drafts.insert(document.clone(), next);
            }
        }
        // As they are after this step.
        let changed: Vec<_> = drafts
            .iter()
            .chain(
                task.drafts
                    .iter()
                    .filter(|(id, _)| !drafts.contains_key(*id)),
            )
            .filter(|(_, d)| d.source != d.base)
            .map(|(id, d)| (id.clone(), d.source.clone()))
            .collect();
        let mut files = Vec::new();
        for (document, draft) in &mut drafts {
            let path = &self.document(document)?.relative;
            if task.is_foreign() {
                draft.reached = self.reach(&draft.base, &draft.source, path)?;
                // An address that nobody agreed to waits, however it came back.
                let mut grants = draft.reached.grants();
                if !self.trusts() && grants.any(|g| !task.acknowledged.contains(g)) {
                    draft.code = true;
                    if let Some(old) = task.drafts.get(document) {
                        let now = || (old.revision.clone(), old.source.clone());
                        draft.shown.get_or_insert_with(now);
                    }
                }
            }
            let others = changed.iter().map(|(id, s)| (id.as_str(), s.as_str()));
            let beside = self.beside((&draft.source, path), others)?;
            files.push(json!({
                "document": document,
                "revision": draft.revision,
                "source": draft.source,
                "model": self.model_beside(beside.as_ref(), &draft.source, path)?,
                "nodes": [],
                "summary": draft.changes,
            }));
        }

        let changed: Vec<_> = drafts.keys().cloned().collect();
        let expires = self.ttl(None)?.saturating_add(self.clock.now());
        let mut resumed = Vec::new();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            if task.state == State::Submitted {
                resumed = (task.drafts.iter())
                    .map(|(document, draft)| (document.clone(), draft.token))
                    .collect();
            }
            let by_hand = task.amended.settle();
            task.commands.extend(by_hand);
            for made in task.made.split_off(kept).iter().rev() {
                task.forget_commands(&made.commands);
            }
            task.drafts.extend(drafts);
            task.denied &= task.drafts.values().any(|d| d.shown.is_some());
            task.step += 1;
            task.state = State::Editing;
        }
        for (document, token) in resumed {
            self.leases.extend(&document, token, expires);
        }
        self.announce_drafts(&params.task, changed.iter());
        let view = self.tasks.get(&params.task)?.view();
        Ok(json!({ "task": view, "files": files, "applied": true }))
    }

    /// The draft without one step that something may have come after.
    fn without(&self, document: &str, draft: &Draft, step: &Turned) -> Outcome<Draft> {
        let version = if draft.revision == step.after.revision {
            step.before.clone()
        } else {
            let path = &self.document(document)?.relative;
            let (after, before) = (&step.after.source, &step.before.source);
            let source = self.carry(after, before, &draft.source, path)?;
            let source = source.ok_or_else(|| {
                Failure::new(
                    Code::HistoryConflict,
                    "The person has changed the same place by hand since, so this cannot be taken back alone. Read the file and edit it instead.",
                )
                .with(json!({ "document": document }))
            })?;
            Version {
                revision: revision(&source),
                changes: guarded(|| self.engine.summarize(&draft.base, &source, path))?,
                source,
            }
        };
        // Code that did not run then has not been allowed as it was. What may run now stays.
        let now = || (draft.revision.clone(), draft.source.clone());
        let shown = step.held.then(|| draft.shown.clone().unwrap_or_else(now));
        Ok(Draft {
            shown,
            revision: version.revision,
            source: version.source,
            changes: version.changes,
            code: step.code,
            ..draft.clone()
        })
    }

    /// The steps on top of another version of a file, without those that do not fit and all before
    /// them.
    pub(super) fn carried_steps(
        &self,
        steps: &[Made],
        document: &str,
        (base, current): (&str, &str),
        path: &str,
    ) -> Outcome<Vec<Made>> {
        let mut carried = Vec::new();
        for made in steps.iter().rev() {
            let mut made = made.clone();
            if let Some(turned) = made.files.get_mut(document) {
                let before = self.carried_version(base, &turned.before, current, path)?;
                let after = self.carried_version(base, &turned.after, current, path)?;
                let (Some(before), Some(after)) = (before, after) else {
                    break;
                };
                (turned.before, turned.after) = (before, after);
            }
            carried.push(made);
        }
        carried.reverse();
        Ok(carried)
    }
}
