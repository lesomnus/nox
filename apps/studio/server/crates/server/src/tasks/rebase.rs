//! What becomes of a draft when something else saves the file under it.
//!
//! A finished draft moves on to the new version if nobody touched the layers that it changed. If
//! that is not possible the task is cancelled, but what was in the draft stays readable, and
//! `task.restore` brings back as much of it as fits.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::amend::Version;
use super::{Draft, Execution, Reached, State, Task};
use crate::engine_api::guarded;
use crate::error::{Code, Failure, Outcome};
use crate::merge::{Hunk, fits, hunks, join, merge, names_known, parts};
use crate::protocol::{LeaseAcquire, SessionKind, TaskRestore};
use crate::studio::{Actor, Core};
use crate::workspace::revision;

/// How many cancelled tasks keep what was in their drafts.
const LOST_LIMIT: usize = 20;
/// Above this, single changes are not tried one by one.
const TRIES: usize = 60;

/// The draft of one file when its task was cancelled.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Lost {
    pub path: String,
    base: String,
    source: String,
    /// An AI session wrote code in it, and whether that was not allowed to run.
    code: bool,
    held: bool,
}

impl Lost {
    pub fn of(path: String, draft: &Draft) -> Self {
        Self {
            path,
            base: draft.base.clone(),
            source: draft.source.clone(),
            code: draft.code,
            held: draft.shown.is_some(),
        }
    }
}

/// As much of a draft as fits on another version.
struct Salvaged {
    source: String,
    applied: usize,
    left: usize,
}

impl Core {
    /// Moves the finished drafts of a document on to its present content. Returns the tasks for
    /// which that worked. The others are as they were.
    pub(crate) fn rebase_drafts(&mut self, document: &str) -> Vec<String> {
        let ids: Vec<_> = self
            .tasks
            .on(document)
            .filter(|t| t.state == State::Submitted)
            .map(|t| t.id.clone())
            .collect();
        ids.into_iter()
            .filter(|id| self.rebase(id, document).unwrap_or(false))
            .collect()
    }

    fn rebase(&mut self, id: &str, document: &str) -> Outcome<bool> {
        let target = self.document(document)?;
        let (path, current) = (target.relative.clone(), target.source.clone());
        let Some(draft) = self.tasks.get(id)?.drafts.get(document) else {
            return Ok(false);
        };
        let base = draft.base.clone();
        let Some(source) = self.carry(&base, &draft.source, &current, &path)? else {
            return Ok(false);
        };
        let shown = match &draft.shown {
            None => None,
            // Without the version that may run, the screen shows the file.
            Some((_, shown)) => {
                let shown = self.carry(&base, shown, &current, &path)?;
                let shown = shown.unwrap_or_else(|| current.clone());
                Some((revision(&shown), shown))
            }
        };
        let next = Draft {
            token: draft.token,
            base_revision: revision(&current),
            revision: revision(&source),
            shown,
            code: draft.code,
            changes: guarded(|| self.engine.summarize(&current, &source, &path))?,
            reached: if self.tasks.get(id)?.is_foreign() {
                self.reach(&current, &source, &path)?
            } else {
                Reached::default()
            },
            base: current.clone(),
            source,
        };
        // Every step by hand has a version of the file, which undo and redo go to.
        let amended = &self.tasks.get(id)?.amended;
        let mut steps = Vec::new();
        for step in amended.done.iter().chain(&amended.undone) {
            let version = if step.document == document {
                self.carried_version(&base, &step.other, &current, &path)?
            } else {
                Some(step.other.clone())
            };
            steps.push(version);
        }
        let made = &self.tasks.get(id)?.made;
        let made = self.carried_steps(made, document, (&base, &current), &path)?;
        let Some(task) = self.tasks.get_mut(id) else {
            return Ok(false);
        };
        task.drafts.insert(document.to_owned(), next);
        task.made = made;
        let undone = steps.split_off(task.amended.done.len());
        if steps.iter().all(Option::is_some) {
            for (step, version) in task
                .amended
                .done
                .iter_mut()
                .zip(steps.into_iter().flatten())
            {
                step.other = version;
            }
            if undone.iter().all(Option::is_some) {
                let undone = undone.into_iter().flatten();
                for (step, version) in task.amended.undone.iter_mut().zip(undone) {
                    step.other = version;
                }
            } else {
                task.amended.undone.clear();
            }
        } else {
            // They stay in the draft, but cannot be taken back one by one any more.
            let commands = task.amended.settle();
            task.commands.extend(commands);
        }
        task.step += 1;
        task.rebased += 1;
        Ok(true)
    }

    pub(super) fn carried_version(
        &self,
        base: &str,
        version: &Version,
        current: &str,
        path: &str,
    ) -> Outcome<Option<Version>> {
        let Some(source) = self.carry(base, &version.source, current, path)? else {
            return Ok(None);
        };
        Ok(Some(Version {
            revision: revision(&source),
            changes: guarded(|| self.engine.summarize(current, &source, path))?,
            source,
        }))
    }

    /// A draft on top of another version of its file, if that has the layers of the draft as they
    /// were.
    pub(super) fn carry(
        &self,
        base: &str,
        draft: &str,
        current: &str,
        path: &str,
    ) -> Outcome<Option<String>> {
        if draft == base || draft == current {
            return Ok(Some(current.to_owned()));
        }
        let (mut own, mut later) = (hunks(base, draft), hunks(base, current));
        let count = own.len();
        join(base, &mut own, &mut later);
        let model = self.inspect(base, path)?;
        // A formatter that only moved something changed nothing about a layer.
        let blank = |h: &Hunk| h.text.trim().is_empty() && base[h.range.clone()].trim().is_empty();
        let real: Vec<_> = later.iter().filter(|h| !blank(h)).cloned().collect();
        if !parts(base, &model, &own).is_disjoint(&parts(base, &model, &real)) {
            return Ok(None);
        }
        let Some(source) = merge(base, &own, &later) else {
            return Ok(None);
        };
        // What both of them did would count twice.
        if own.len() == count {
            let layers = |source: &str| Ok(self.inspect(source, path)?.layers.len());
            if layers(&source)? + model.layers.len() != layers(draft)? + layers(current)? {
                return Ok(None);
            }
        }
        Ok(self.sound(&source, current, path)?.then_some(source))
    }

    /// Whether a combined source is no more broken than the file.
    fn sound(&self, source: &str, current: &str, path: &str) -> Outcome<bool> {
        let broken = |source: &str| guarded(|| !self.engine.diagnose(source, path).is_empty());
        Ok(
            (names_known(source) || !names_known(current))
                && (!broken(source)? || broken(current)?),
        )
    }

    /// Every change of a draft that nobody was in the way of.
    fn salvage(&self, base: &str, draft: &str, current: &str, path: &str) -> Outcome<Salvaged> {
        let (mut own, mut later) = (hunks(base, draft), hunks(base, current));
        let count = own.len();
        if let Some(source) = self.carry(base, draft, current, path)? {
            return Ok(Salvaged {
                source,
                applied: count,
                left: 0,
            });
        }
        join(base, &mut own, &mut later);
        let joined = count - own.len();
        own.retain(|h| fits(h, &later));
        let attempt = |chosen: &[Hunk]| -> Outcome<Option<String>> {
            let Some(source) = merge(base, chosen, &later) else {
                return Ok(None);
            };
            Ok(self.sound(&source, current, path)?.then_some(source))
        };
        let mut chosen = own.clone();
        let mut found = attempt(&chosen)?;
        if found.is_none() && own.len() <= TRIES {
            // Some only make sense with another one that does not fit. The start and the end of a
            // container are two that need each other.
            chosen.clear();
            let mut waiting = own;
            while !waiting.is_empty() {
                let hunk = waiting.remove(0);
                let mut with = None;
                for partner in std::iter::once(None).chain((0..waiting.len()).map(Some)) {
                    let mut next = chosen.clone();
                    next.push(hunk.clone());
                    next.extend(partner.map(|at: usize| waiting[at].clone()));
                    next.sort_by_key(|h| (h.range.start, h.range.end));
                    if let Some(source) = attempt(&next)? {
                        with = Some((next, source, partner));
                        break;
                    }
                }
                if let Some((next, source, partner)) = with {
                    chosen = next;
                    found = Some(source);
                    if let Some(at) = partner {
                        waiting.remove(at);
                    }
                }
            }
        }
        let applied = if found.is_some() {
            chosen.len() + joined
        } else {
            0
        };
        Ok(Salvaged {
            source: found.unwrap_or_else(|| current.to_owned()),
            applied,
            left: count - applied,
        })
    }

    pub(crate) fn announce_rebased(&mut self, id: &str, document: &str) {
        self.announce_drafts(id, std::iter::once(&document.to_owned()));
    }

    /// Keeps what a cancelled task had, so that nothing is gone without a word.
    pub(super) fn keep_lost(&mut self, id: &str, drafts: &BTreeMap<String, Draft>) {
        let lost: BTreeMap<_, _> = drafts
            .iter()
            .filter(|(_, d)| d.revision != d.base_revision)
            .filter_map(|(document, d)| {
                let path = self.documents.get(document)?.relative.clone();
                Some((document.clone(), Lost::of(path, d)))
            })
            .collect();
        if let Some(task) = self.tasks.get_mut(id) {
            task.lost = lost;
        }
        let mut kept = 0;
        for task in self.tasks.all.values_mut().rev() {
            if !task.lost.is_empty() {
                kept += 1;
                if kept > LOST_LIMIT {
                    task.lost.clear();
                }
            }
        }
    }

    /// Like the view of a draft, for one that is no longer open.
    pub(super) fn lost_view(&self, document: &str, lost: &Lost) -> Outcome<Value> {
        let changes = guarded(|| self.engine.summarize(&lost.base, &lost.source, &lost.path))?;
        Ok(json!({
            "document": document,
            "path": lost.path,
            "baseRevision": revision(&lost.base),
            "baseSource": lost.base,
            "revision": revision(&lost.source),
            "source": lost.source,
            "preview": null,
            "model": self.model(&lost.source, &lost.path)?,
            "summary": changes,
        }))
    }

    pub(super) fn forget_lost(&mut self, id: &str) -> Outcome<Value> {
        if let Some(task) = self.tasks.get_mut(id) {
            task.lost.clear();
        }
        self.announce_task(id)
    }

    /// Whether the caller may decide about a task: it is the approver, or that one is gone.
    pub(super) fn answers_for(&self, caller: &Actor, task: &Task) -> bool {
        caller.kind == SessionKind::Human
            && (task.approver == caller.id || self.is_gone(&task.approver))
    }

    /// Opens a cancelled task again, with what still fits of its drafts, for its approver.
    pub(crate) fn restore(&mut self, caller: &Actor, params: &TaskRestore) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        if !self.answers_for(caller, task) {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that began the task can bring its draft back.",
            ));
        }
        if task.state != State::Cancelled || task.lost.is_empty() {
            return Err(task.closed());
        }
        let held = matches!(task.execution(), Execution::Pending | Execution::Denied);
        let lost = task.lost.clone();
        let actor = task.actor.id.clone();
        let (mut applied, mut left) = (0, 0);
        let mut found = Vec::new();
        for (document, lost) in &lost {
            if self.sync(document).is_err() {
                // The file is gone.
                left += hunks(&lost.base, &lost.source).len();
                continue;
            }
            self.expect_idle(document)?;
            let current = self.document(document)?.source.clone();
            let part = self.salvage(&lost.base, &lost.source, &current, &lost.path)?;
            applied += part.applied;
            left += part.left;
            if part.source != current {
                found.push((document.clone(), current, part.source, lost));
            }
        }
        if found.is_empty() {
            return Err(Failure::new(
                Code::EditRejected,
                "Nothing of this draft fits the file as it is now.",
            )
            .with(json!({ "reason": "nothing_fits" })));
        }
        let documents: Vec<_> = found.iter().map(|(d, ..)| d.clone()).collect();
        let acquire = LeaseAcquire {
            documents: documents.clone(),
            ttl_ms: None,
        };
        self.acquire(caller, acquire)?;
        let ttl = self.ttl(None)?;
        self.transfer(caller, &actor, &documents, ttl);
        let mut drafts = BTreeMap::new();
        for (document, current, source, lost) in found {
            let mut draft = self.draft(&document)?;
            draft.changes = guarded(|| self.engine.summarize(&current, &source, &lost.path))?;
            draft.revision = revision(&source);
            draft.source = source;
            draft.code = lost.code;
            if held && lost.held {
                draft.shown = Some((revision(&current), current));
            }
            drafts.insert(document, draft);
        }
        let key = self.key_of(&caller.id);
        if let Some(task) = self.tasks.get_mut(&params.task) {
            let commands = task.amended.settle();
            task.commands.extend(commands);
            task.approver.clone_from(&caller.id);
            if !task.approver_keys.contains(&key) {
                task.approver_keys.push(key);
            }
            task.drafts = drafts;
            task.lost.clear();
            task.ended = None;
            task.state = State::Submitted;
            task.reason = None;
            task.step += 1;
        }
        self.assess(&params.task)?;
        self.announce_task(&params.task)?;
        self.announce_drafts(&params.task, documents.iter());
        let view = self.tasks.get(&params.task)?.view();
        Ok(json!({ "task": view, "applied": applied, "left": left }))
    }
}
