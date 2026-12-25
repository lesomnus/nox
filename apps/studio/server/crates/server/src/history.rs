//! Undo and redo by task, across all files a task changed.
//!
//! Entries keep whole snapshots. An entry can be undone or redone only if every one of its files
//! has exactly the content the entry left there, so history never overwrites anything it does
//! not know about.

use std::collections::{BTreeSet, VecDeque};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use crate::documents::Change;
use crate::engine_api::{ChangeSummary, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::{HistoryRead, HistoryStep, SessionKind};
use crate::studio::{Actor, Core};
use crate::workspace::revision;

pub struct FileChange {
    pub document: String,
    pub path: String,
    pub before: String,
    pub after: String,
    /// What changed by symbol, unless one of the versions cannot be read.
    pub changes: Option<ChangeSummary>,
}

pub struct Entry {
    id: u64,
    summary: String,
    task: Option<String>,
    actor: Actor,
    at: u64,
    commands: Vec<Value>,
    files: Vec<FileChange>,
    /// Set while the entry is undone. Later undos have higher numbers.
    undone: Option<u64>,
}

impl Entry {
    pub fn new(
        summary: String,
        task: Option<String>,
        actor: Actor,
        commands: Vec<Value>,
        files: Vec<FileChange>,
    ) -> Self {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
        Self {
            id: 0,
            summary,
            task,
            actor,
            at,
            commands,
            files,
            undone: None,
        }
    }

    fn name(&self) -> String {
        format!("h-{}", self.id)
    }

    fn touches(&self, documents: &BTreeSet<String>) -> bool {
        self.files.iter().any(|f| documents.contains(&f.document))
    }

    fn documents(&self) -> BTreeSet<String> {
        self.files.iter().map(|f| f.document.clone()).collect()
    }

    fn bytes(&self) -> usize {
        self.files
            .iter()
            .map(|f| f.before.len() + f.after.len())
            .sum()
    }

    fn view(&self) -> Value {
        json!({
            "id": self.name(),
            "summary": self.summary,
            "task": self.task,
            "actor": self.actor.id,
            // The session itself may be gone by now.
            "by": { "kind": self.actor.kind, "label": self.actor.label },
            "at": self.at,
            "undone": self.undone.is_some(),
            "documents": self.files.iter().map(|f| json!({
                "document": f.document,
                "path": f.path,
                "changes": f.changes,
            })).collect::<Vec<_>>(),
        })
    }
}

#[derive(Default)]
pub struct History {
    /// Oldest first, including undone entries.
    entries: VecDeque<Entry>,
    issued: u64,
    undos: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Undo,
    Redo,
}

impl History {
    pub fn view(&self) -> Value {
        let next = |direction| self.next(direction, None).map(Entry::name);
        json!({
            "entries": self.entries.iter().map(Entry::view).collect::<Vec<_>>(),
            "undo": next(Direction::Undo),
            "redo": next(Direction::Redo),
        })
    }

    fn next(&self, direction: Direction, document: Option<&str>) -> Option<&Entry> {
        let mut entries = self
            .entries
            .iter()
            .filter(|e| document.is_none_or(|d| e.files.iter().any(|f| f.document == d)));
        match direction {
            Direction::Undo => entries.rfind(|e| e.undone.is_none()),
            Direction::Redo => entries
                .filter(|e| e.undone.is_some())
                .max_by_key(|e| e.undone),
        }
    }

    fn get(&self, name: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.name() == name)
    }

    /// The entry that has to be undone or redone first because it shares a file.
    fn blocker(&self, entry: &Entry, direction: Direction) -> Option<&Entry> {
        let documents = entry.documents();
        let mut others = self.entries.iter().filter(|e| e.touches(&documents));
        match direction {
            Direction::Undo => others.rfind(|e| e.id > entry.id && e.undone.is_none()),
            Direction::Redo => others.find(|e| e.id < entry.id && e.undone.is_some()),
        }
    }

    /// Adds an entry. Undone entries that can no longer be redone go away: those that share a
    /// file with it, and later ones that built on those.
    fn record(&mut self, mut entry: Entry, max_entries: usize, max_bytes: usize) {
        self.issued += 1;
        entry.id = self.issued;
        self.drop_undone(entry.documents());
        self.entries.push_back(entry);
        let mut bytes: usize = self.entries.iter().map(Entry::bytes).sum();
        while self.entries.len() > 1 && (self.entries.len() > max_entries || bytes > max_bytes) {
            if let Some(oldest) = self.entries.pop_front()
                && oldest.undone.is_some()
            {
                self.drop_undone(oldest.documents());
            }
            bytes = self.entries.iter().map(Entry::bytes).sum();
        }
    }

    fn drop_undone(&mut self, mut lost: BTreeSet<String>) {
        self.entries.retain(|e| {
            let unreachable = e.undone.is_some() && e.touches(&lost);
            if unreachable {
                lost.extend(e.documents());
            }
            !unreachable
        });
    }

    /// Drops every entry that cannot be applied again because this document changed outside:
    /// entries that contain it, and entries that can only be reached through those.
    fn forget(&mut self, document: &str) -> bool {
        let count = self.entries.len();
        let start = BTreeSet::from([document.to_owned()]);
        self.drop_undone(start.clone());
        let mut lost = start;
        let mut kept = VecDeque::new();
        while let Some(entry) = self.entries.pop_back() {
            if entry.undone.is_none() && entry.touches(&lost) {
                lost.extend(entry.documents());
            } else {
                kept.push_front(entry);
            }
        }
        self.entries = kept;
        self.entries.len() != count
    }

    fn mark(&mut self, id: u64, direction: Direction) {
        self.undos += 1;
        let undone = (direction == Direction::Undo).then_some(self.undos);
        if let Some(entry) = self.entries.iter_mut().find(|e| e.id == id) {
            entry.undone = undone;
        }
    }
}

impl Core {
    /// Records changes that were just written. Returns the ID of the entry, if there is one.
    pub(crate) fn remember(&mut self, mut entry: Entry) -> Option<String> {
        if entry.files.is_empty() {
            return None;
        }
        for file in &mut entry.files {
            // An entry without a summary is better than a save that fails after it was written.
            let summary = || self.engine.summarize(&file.before, &file.after, &file.path);
            file.changes = guarded(summary).ok().flatten();
        }
        let (entries, bytes) = (self.settings.history_entries, self.settings.history_bytes);
        self.history.record(entry, entries, bytes);
        self.announce_history();
        self.history.entries.back().map(Entry::name)
    }

    pub(crate) fn forget_history(&mut self, document: &str) {
        if self.history.forget(document) {
            self.announce_history();
        }
    }

    fn announce_history(&mut self) {
        let view = self.history.view();
        self.emit("history.changed", json!({ "history": view }));
    }

    pub(crate) fn read_history(&self, params: &HistoryRead) -> Outcome<Value> {
        let entry = self.history.get(&params.entry).ok_or_else(gone)?;
        let mut view = entry.view();
        view["commands"] = json!(entry.commands);
        view["files"] = entry
            .files
            .iter()
            .map(|f| {
                json!({
                    "document": f.document,
                    "path": f.path,
                    "before": f.before,
                    "after": f.after,
                })
            })
            .collect();
        Ok(json!({ "entry": view }))
    }

    pub(crate) fn travel(
        &mut self,
        actor: &Actor,
        params: HistoryStep,
        direction: Direction,
    ) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a human session can undo and redo.",
            ));
        }
        let entry = match &params.entry {
            Some(name) => self.history.get(name).ok_or_else(gone)?,
            None => self
                .history
                .next(direction, params.document.as_deref())
                .ok_or_else(empty)?,
        };
        let (name, documents) = (entry.name(), entry.documents());
        for document in &documents {
            // Forgets the entry if one of its files changed outside.
            self.sync(document)?;
        }
        let entry = self.history.get(&name).ok_or_else(|| {
            Failure::new(
                Code::RevisionConflict,
                "A file of this entry changed outside, so it cannot be applied any more.",
            )
            .with(json!({ "entry": name }))
        })?;
        if entry.undone.is_some() != (direction == Direction::Redo) {
            return Err(empty().with(json!({ "entry": name })));
        }
        if let Some(blocker) = self.history.blocker(entry, direction) {
            return Err(Failure::new(
                Code::HistoryBlocked,
                "Another entry that changed the same file comes first.",
            )
            .with(json!({ "entry": name, "blockedBy": blocker.name() })));
        }
        let given: BTreeSet<_> = params.leases.iter().map(|l| l.document.clone()).collect();
        if !documents.is_subset(&given) {
            return Err(Failure::new(
                Code::LeaseRequired,
                "Pass the lease of every document this entry changed.",
            )
            .with(json!({ "entry": name, "documents": documents })));
        }
        for grant in &params.leases {
            self.leases.check(&actor.id, grant)?;
        }
        for document in &documents {
            self.expect_idle(document)?;
        }
        let changes = entry
            .files
            .iter()
            .map(|file| {
                let (from, to) = match direction {
                    Direction::Undo => (&file.after, &file.before),
                    Direction::Redo => (&file.before, &file.after),
                };
                Change {
                    document: file.document.clone(),
                    base_revision: revision(from),
                    after: to.clone(),
                }
            })
            .collect();
        let id = entry.id;
        let kind = match direction {
            Direction::Undo => "undo",
            Direction::Redo => "redo",
        };
        self.write(
            changes,
            json!({ "kind": kind, "session": actor.id, "entry": name }),
        )?;
        self.history.mark(id, direction);
        self.announce_history();
        let entry = self.history.get(&name).ok_or_else(gone)?;
        let mut revisions = Vec::new();
        for document in &documents {
            let revision = &self.document(document)?.revision;
            revisions.push(json!({ "document": document, "revision": revision }));
        }
        Ok(json!({ "entry": entry.view(), "documents": revisions }))
    }
}

fn gone() -> Failure {
    Failure::new(Code::HistoryNotFound, "This entry is no longer kept.")
}

fn empty() -> Failure {
    Failure::new(Code::HistoryEmpty, "There is nothing to undo or redo here.")
}
