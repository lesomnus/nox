//! Undo and redo by task, across all files a task changed.
//!
//! Entries keep whole snapshots. If a file still has the content the entry left there, undo puts
//! the other snapshot back. If somebody else changed it since, only what the entry changed is taken
//! back, and only if that is in other places. See `merge.rs`.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::documents::{Change, document_id};
use crate::engine_api::{Action, ChangeSummary, Command, Extraction, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::kept::{Loaded, State};
use crate::merge::{hunks, merge, parts};
use crate::protocol::{ChangedFile, HistoryFollow, HistoryRead, HistoryStep, NewFile, SessionKind};
use crate::sessions::hashed;
use crate::studio::{Actor, Core};
use crate::workspace::revision;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub document: String,
    pub path: String,
    pub before: String,
    pub after: String,
    /// What changed by symbol, unless one of the versions cannot be read.
    pub changes: Option<ChangeSummary>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub(crate) id: u64,
    summary: String,
    task: Option<String>,
    actor: Actor,
    /// The session that undoes it: the actor, or the approver of a task of an AI session.
    owner: String,
    at: u64,
    commands: Vec<Value>,
    files: Vec<FileChange>,
    /// What an AI session wrote into it that a person agreed to by name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    acknowledged: Vec<Value>,
    /// The file that came with it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) created: Option<NewFile>,
    /// Set while the entry is undone. Later undos have higher numbers.
    pub(crate) undone: Option<u64>,
    /// Another number whenever the entry got other content, for `kept.rs`.
    #[serde(skip)]
    pub(crate) version: u64,
}

impl Entry {
    pub fn new(
        summary: String,
        task: Option<String>,
        actor: Actor,
        owner: String,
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
            owner,
            at,
            commands,
            files,
            acknowledged: Vec::new(),
            created: None,
            undone: None,
            version: 0,
        }
    }

    pub fn with_agreed(self, acknowledged: Vec<Value>) -> Self {
        Self {
            acknowledged,
            ..self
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

    /// The documents, and the file that came with them. What was changed in there builds on it.
    fn reach(&self) -> BTreeSet<String> {
        let mut all = self.documents();
        all.extend(self.created.iter().map(|file| document_id(&file.path)));
        all
    }

    fn reaches(&self, documents: &BTreeSet<String>) -> bool {
        !self.reach().is_disjoint(documents)
    }

    fn bytes(&self) -> usize {
        self.files
            .iter()
            .map(|f| f.before.len() + f.after.len())
            .chain(self.created.iter().map(|f| f.source.len()))
            .sum()
    }

    fn view(&self) -> Value {
        json!({
            "id": self.name(),
            "summary": self.summary,
            "task": self.task,
            "actor": self.actor.id,
            "owner": self.owner,
            // The session itself may be gone by now.
            "by": { "kind": self.actor.kind, "label": self.actor.label },
            "at": self.at,
            "undone": self.undone.is_some(),
            "undoneAs": self.undone,
            "created": self.created.as_ref().map(|file| &file.path),
            "acknowledged": self.acknowledged,
            "documents": self.files.iter().map(|f| json!({
                "document": f.document,
                "path": f.path,
                "changes": f.changes,
            })).collect::<Vec<_>>(),
        })
    }
}

/// By session and document, the other documents whose steps count as steps of that one.
pub type Views = BTreeMap<String, BTreeMap<String, BTreeSet<String>>>;

#[derive(Default)]
pub struct History {
    /// Oldest first, including undone entries.
    entries: VecDeque<Entry>,
    issued: u64,
    undos: u64,
    versions: u64,
    /// What a save outside Studio ended, as clients see it, so that they can tell. Oldest first.
    lost: VecDeque<Value>,
    views: Views,
}

/// How many documents a session can follow with one, and with how many. Screens have a few.
const VIEW_LIMIT: usize = 200;

/// How many of the lost entries are kept.
const LOST_LIMIT: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Undo,
    Redo,
}

impl History {
    pub fn view(&self) -> Value {
        let owners: BTreeSet<_> = self.entries.iter().map(|e| &e.owner).collect();
        let next = |direction| -> BTreeMap<_, _> {
            let of = |owner| Some((owner, self.next(direction, None, owner)?.name()));
            owners.iter().filter_map(|owner| of(*owner)).collect()
        };
        json!({
            "entries": self.entries.iter().map(Entry::view).collect::<Vec<_>>(),
            "undo": next(Direction::Undo),
            "redo": next(Direction::Redo),
            "lost": self.lost,
        })
    }

    /// The entry that undo or redo takes when `owner` does not name one.
    fn next(&self, direction: Direction, document: Option<&str>, owner: &str) -> Option<&Entry> {
        let seen = document.map(|document| {
            let with = (self.views.get(owner)).and_then(|views| views.get(document));
            let mut seen = with.cloned().unwrap_or_default();
            seen.insert(document.to_owned());
            seen
        });
        let mut entries = self
            .entries
            .iter()
            .filter(|e| e.owner == owner)
            .filter(|e| seen.as_ref().is_none_or(|seen| e.touches(seen)));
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

    /// The entry of the same owner that has to be undone or redone first because it shares a file.
    fn blocker(&self, entry: &Entry, direction: Direction) -> Option<&Entry> {
        let documents = entry.reach();
        let mut others = self
            .entries
            .iter()
            .filter(|e| e.owner == entry.owner && e.reaches(&documents));
        match direction {
            Direction::Undo => others.rfind(|e| e.id > entry.id && e.undone.is_none()),
            Direction::Redo => others.find(|e| e.id < entry.id && e.undone.is_some()),
        }
    }

    /// Who else changed a file of the entry since, by label.
    fn others_since(&self, entry: &Entry) -> Vec<&str> {
        let documents = entry.documents();
        let labels: BTreeSet<_> = self
            .entries
            .iter()
            .filter(|e| e.id > entry.id && e.owner != entry.owner && e.touches(&documents))
            .map(|e| e.actor.label.as_str())
            .collect();
        labels.into_iter().collect()
    }

    /// These documents, and all that the session sees in one history with one of them.
    fn seen_with(&self, owner: &str, documents: BTreeSet<String>) -> BTreeSet<String> {
        let mut all = documents.clone();
        for (document, with) in self.views.get(owner).into_iter().flatten() {
            if documents.contains(document) || !with.is_disjoint(&documents) {
                all.insert(document.clone());
                all.extend(with.iter().cloned());
            }
        }
        all
    }

    /// Adds an entry. Undone entries of its owner that can no longer be redone go away: those that
    /// share a file with it or are in the same history for the owner, and later ones that built on
    /// those.
    fn record(&mut self, mut entry: Entry, max_entries: usize, max_bytes: usize) {
        if entry.id == 0 {
            self.issued += 1;
            entry.id = self.issued;
        }
        self.versions += 1;
        entry.version = self.versions;
        let over = self.seen_with(&entry.owner, entry.reach());
        self.drop_undone(over, Some(&entry.owner));
        self.entries.push_back(entry);
        let mut bytes: usize = self.entries.iter().map(Entry::bytes).sum();
        while self.entries.len() > 1 && (self.entries.len() > max_entries || bytes > max_bytes) {
            if let Some(oldest) = self.entries.pop_front()
                && oldest.undone.is_some()
            {
                self.drop_undone(oldest.reach(), Some(&oldest.owner));
            }
            bytes = self.entries.iter().map(Entry::bytes).sum();
        }
    }

    /// The place of an entry that a change can become a part of: nothing happened to the only file
    /// of both since.
    fn extendable(&self, name: &str, by: &Entry) -> Option<usize> {
        let at = self.entries.iter().position(|e| e.name() == name)?;
        let entry = &self.entries[at];
        let ([old], [new]) = (entry.files.as_slice(), by.files.as_slice()) else {
            return None;
        };
        let follows = old.document == new.document && old.after == new.before;
        let documents = by.documents();
        let is_last = !(self.entries.iter().skip(at + 1))
            .any(|later| later.undone.is_none() && later.touches(&documents));
        (entry.owner == by.owner && entry.undone.is_none() && follows && is_last).then_some(at)
    }

    fn drop_undone(&mut self, mut lost: BTreeSet<String>, owner: Option<&str>) {
        self.entries.retain(|e| {
            let unreachable = e.undone.is_some()
                && owner.is_none_or(|owner| e.owner == owner)
                && e.reaches(&lost);
            if unreachable {
                lost.extend(e.reach());
            }
            !unreachable
        });
    }

    /// Drops every entry that cannot be applied again because this document changed outside:
    /// entries that contain it, and entries that can only be reached through those.
    fn forget(&mut self, document: &str) -> bool {
        let before: Vec<_> = self.entries.iter().map(|e| (e.id, e.view())).collect();
        let start = BTreeSet::from([document.to_owned()]);
        self.drop_undone(start.clone(), None);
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
        let gone = before
            .into_iter()
            .filter(|(id, _)| self.entries.iter().all(|e| e.id != *id));
        let count = self.lost.len();
        self.lost.extend(gone.map(|(_, view)| view));
        let any = self.lost.len() != count;
        while self.lost.len() > LOST_LIMIT {
            self.lost.pop_front();
        }
        any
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
    /// Records changes that were just written, as a part of the entry `extend` if that is possible.
    /// Returns the ID of the entry, if there is one.
    pub(crate) fn remember(&mut self, mut entry: Entry, extend: Option<&str>) -> Option<String> {
        if entry.files.is_empty() {
            return None;
        }
        let at = extend.and_then(|name| self.history.extendable(name, &entry));
        if let Some(first) = at.and_then(|at| self.history.entries.remove(at)) {
            // It becomes the latest one, with its own name.
            entry.id = first.id;
            entry.summary = first.summary;
            entry.created = entry.created.or(first.created);
            entry.commands.splice(0..0, first.commands);
            entry.acknowledged.splice(0..0, first.acknowledged);
            for (file, old) in entry.files.iter_mut().zip(first.files) {
                file.before = old.before;
            }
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

    /// Has the entry take a new file with it. Called before anybody else can take a step.
    pub(crate) fn with_file(&mut self, name: &str, file: NewFile) {
        self.history.versions += 1;
        let version = self.history.versions;
        let mut entries = self.history.entries.iter_mut();
        if let Some(entry) = entries.find(|e| e.name() == name) {
            entry.created = Some(file);
            entry.version = version;
            self.keep_history();
        }
    }

    /// The session sees the steps of these documents as steps of the first one from now on.
    pub(crate) fn follow(&mut self, actor: &Actor, params: HistoryFollow) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            let message = "Only a human session has steps to follow.";
            return Err(Failure::new(Code::Forbidden, message));
        }
        for document in params.documents.iter().chain([&params.document]) {
            self.document(document)?;
        }
        let views = self.history.views.entry(actor.id.clone()).or_default();
        let is_full = views.len() >= VIEW_LIMIT && !views.contains_key(&params.document);
        if is_full || params.documents.len() > VIEW_LIMIT {
            let message = "A session cannot follow that many documents.";
            return Err(Failure::new(Code::InvalidRequest, message));
        }
        views.insert(params.document, params.documents);
        self.keep_history();
        Ok(json!({}))
    }

    pub(crate) fn forget_history(&mut self, document: &str) {
        if self.history.forget(document) {
            self.announce_history();
        }
    }

    fn announce_history(&mut self) {
        self.keep_history();
        let view = self.history.view();
        self.emit("history.changed", json!({ "history": view }));
    }

    /// Writes down what changed. Only sessions that still run have a key that is not known yet.
    pub(crate) fn keep_history(&mut self) {
        let owners: BTreeSet<_> = self.history.entries.iter().map(|e| &e.owner).collect();
        let lost = self.history.lost.iter().filter_map(|e| e["owner"].as_str());
        let owners: BTreeSet<_> = owners.into_iter().map(String::as_str).chain(lost).collect();
        self.owners.retain(|id, _| owners.contains(id.as_str()));
        for id in owners {
            if let Some(session) = self.sessions.get(id) {
                self.owners.insert(id.to_owned(), hashed(&session.key));
            }
        }
        let (sessions, known) = (&self.sessions, &self.owners);
        (self.history.views).retain(|id, _| known.contains_key(id) || sessions.get(id).is_some());
        let documents: BTreeSet<_> = (self.history.entries.iter())
            .flat_map(|e| e.files.iter().map(|f| &f.document))
            .collect();
        let state = State {
            issued: self.history.issued,
            sessions: self.sessions.issued(),
            revisions: documents
                .into_iter()
                .filter_map(|id| Some((id.clone(), self.documents.get(id)?.revision.clone())))
                .collect(),
            owners: self.owners.clone(),
            views: self.history.views.clone(),
        };
        let lost = self.history.lost.iter().cloned().collect();
        self.kept.save(self.history.entries.iter(), lost, state);
    }

    /// Takes over the history of the last run, without the entries of files that are different now.
    pub(crate) fn restore_history(&mut self) {
        let Loaded {
            entries,
            lost,
            state,
        } = self.kept.load();
        self.sessions.skip(state.sessions);
        self.owners = state.owners;
        self.history.issued = state.issued;
        self.history.views = state.views;
        self.history.lost = lost.into();
        let mut files = BTreeMap::new();
        for mut entry in entries {
            // Tasks count from the beginning again.
            entry.task = None;
            self.history.issued = self.history.issued.max(entry.id);
            self.history.undos = self.history.undos.max(entry.undone.unwrap_or(0));
            self.history.versions += 1;
            entry.version = self.history.versions;
            for file in &entry.files {
                files.insert(file.document.clone(), file.path.clone());
            }
            self.history.entries.push_back(entry);
        }
        for (document, path) in files {
            // It stays open, so that a change from outside is noticed from now on.
            let _ = self.open_document(&path);
            let now = self.documents.get(&document).map(|d| &d.revision);
            if now.is_none() || now != state.revisions.get(&document) {
                self.history.forget(&document);
            }
        }
        self.keep_history();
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
                    "revisions": { "before": revision(&f.before), "after": revision(&f.after) },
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
                .next(direction, params.document.as_deref(), &actor.id)
                .ok_or_else(empty)?,
        };
        let (name, documents) = (entry.name(), entry.documents());
        for document in &documents {
            // Forgets the entry if one of its files changed outside.
            if let Err(failure) = self.sync(document) {
                // A file that comes with another entry is not there before that.
                let entry = self.history.get(&name);
                let blocker = entry.and_then(|e| self.history.blocker(e, direction));
                return Err(blocker.map_or(failure, |blocker| blocked(&name, blocker)));
            }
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
            return Err(blocked(&name, blocker));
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
        let kind = match direction {
            Direction::Undo => "undo",
            Direction::Redo => "redo",
        };
        // What the new file has now, and what was before the entry with that in it.
        let changed = (entry.created.as_ref())
            .filter(|_| direction == Direction::Undo)
            .and_then(|file| self.changed_file(file));
        let back = changed
            .as_deref()
            .and_then(|now| guarded(|| self.brought_back(entry, now)).ok().flatten());
        if let (Some(file), Some(_)) = (&entry.created, &changed)
            && match params.changed {
                None => true,
                Some(ChangedFile::BringBack) => back.is_none(),
                Some(ChangedFile::Keep) => false,
            }
        {
            let message = format!("{} was changed after it was created.", file.path);
            return Err(Failure::new(Code::HistoryConflict, message).with(json!({
                "entry": name,
                "op": kind,
                "created": file.path,
                "fits": back.is_some(),
            })));
        }
        let back = back.filter(|_| params.changed == Some(ChangedFile::BringBack));
        let mut changes = Vec::new();
        let (mut shared, mut fits) = (false, true);
        for file in &entry.files {
            let (from, to) = match direction {
                Direction::Undo => (&file.after, back.as_ref().unwrap_or(&file.before)),
                Direction::Redo => (&file.before, &file.after),
            };
            let current = &self.document(&file.document)?.source;
            let after = if from == current {
                to.clone()
            } else {
                let combined = self.combine(from, to, current, &file.path)?;
                shared |= combined.shared;
                fits &= combined.source.is_some();
                combined.source.unwrap_or_default()
            };
            changes.push(Change {
                document: file.document.clone(),
                base_revision: revision(current),
                after,
            });
        }
        if !fits || (shared && !params.force) {
            let others = self.history.others_since(entry);
            let who = match others.as_slice() {
                [] => "Somebody else".to_owned(),
                [first @ .., last] if !first.is_empty() => {
                    format!("{} and {last}", first.join(", "))
                }
                [only] | [.., only] => (*only).to_owned(),
            };
            let what = match direction {
                Direction::Undo => "undoing it would lose that work",
                Direction::Redo => "redoing it would lose that work",
            };
            let message = if fits {
                format!("{who} has changed the same layer since.")
            } else {
                format!("{who} has changed the same place since, and {what}.")
            };
            return Err(Failure::new(Code::HistoryConflict, message)
                .with(json!({ "entry": name, "others": others, "force": fits, "op": kind, "changed": params.changed })));
        }
        let id = entry.id;
        let mut created = entry.created.clone();
        let there = match &created {
            Some(file) if direction == Direction::Redo => self.add_file(file, true)?,
            _ => false,
        };
        let origin = json!({ "kind": kind, "session": actor.id, "entry": name });
        if let Err(failure) = self.write(changes, origin, actor) {
            if let (Some(file), true) = (&created, there) {
                self.take_file(file, &actor.id);
            }
            return Err(failure);
        }
        // From now on it is the entry that made the file as it was at last, so that redo has that too.
        if let (Some(before), Some(now)) = (back, changed) {
            self.history.versions += 1;
            let version = self.history.versions;
            if let Some(entry) = self.history.entries.iter_mut().find(|e| e.id == id) {
                if let [file] = entry.files.as_mut_slice() {
                    file.before = before;
                }
                if let Some(file) = &mut entry.created {
                    file.source = now;
                }
                entry.version = version;
                created.clone_from(&entry.created);
            }
        }
        let kept = match &created {
            Some(file) if direction == Direction::Undo => {
                (!self.take_file(file, &actor.id)).then(|| file.path.clone())
            }
            _ => None,
        };
        self.history.mark(id, direction);
        self.announce_history();
        let entry = self.history.get(&name).ok_or_else(gone)?;
        let mut revisions = Vec::new();
        for document in &documents {
            let revision = &self.document(document)?.revision;
            revisions.push(json!({ "document": document, "revision": revision }));
        }
        Ok(json!({ "entry": entry.view(), "documents": revisions, "kept": kept }))
    }
}

/// A step of the history on top of what others did.
struct Combined {
    /// The new content, if the step can be taken without touching the work of others.
    source: Option<String>,
    /// Others changed the same nodes, though maybe in other places.
    shared: bool,
}

impl Core {
    /// The only file of an entry as it was before, with the present content of the component that the
    /// entry made of a part of it.
    fn brought_back(&self, entry: &Entry, now: &str) -> Option<String> {
        let ([file], Some(created)) = (entry.files.as_slice(), &entry.created) else {
            return None;
        };
        let mut command = entry.commands.first()?.clone();
        for name in ["document", "revision"] {
            command.as_object_mut()?.remove(name);
        }
        let command: Command = serde_json::from_value(command).ok()?;
        let Action::Extract {
            id,
            name,
            to,
            scope,
            module: Some(module),
        } = &command.action
        else {
            return None;
        };
        let of = Extraction {
            source: &file.before,
            file: &file.path,
            to: to.as_deref(),
            scope: *scope,
            module,
            name,
            id,
        };
        let merge = |base: &str, one: &str, other: &str| {
            merge(base, &hunks(base, one), &hunks(base, other))
        };
        self.engine.bring_back(&of, (&created.source, now), &merge)
    }

    /// Takes the step between two versions on a file that is neither of them.
    fn combine(&self, from: &str, to: &str, current: &str, path: &str) -> Outcome<Combined> {
        let (step, later) = (hunks(from, to), hunks(from, current));
        let inspect = |source: &str| self.inspect(source, path);
        let base = inspect(from)?;
        let shared = !parts(from, &base, &step).is_disjoint(&parts(from, &base, &later));
        let Some(source) = merge(from, &step, &later) else {
            return Ok(Combined {
                source: None,
                shared: true,
            });
        };
        // The text can fit where the code does not, for example without an import that others use
        // by now. Then a layer would no longer be one.
        let broken = |source: &str| guarded(|| !self.engine.diagnose(source, path).is_empty());
        let layers = |source: &str| Ok(inspect(source)?.layers.len());
        let complete = layers(&source)? + base.layers.len() == layers(to)? + layers(current)?;
        let sound = complete && (!broken(&source)? || broken(current)?);
        Ok(Combined {
            source: sound.then_some(source),
            shared,
        })
    }
}

fn blocked(entry: &str, blocker: &Entry) -> Failure {
    Failure::new(
        Code::HistoryBlocked,
        "Another entry that changed the same file comes first.",
    )
    .with(json!({ "entry": entry, "blockedBy": blocker.name() }))
}

fn gone() -> Failure {
    Failure::new(Code::HistoryNotFound, "This entry is no longer kept.")
}

fn empty() -> Failure {
    Failure::new(
        Code::HistoryEmpty,
        "This session has nothing to undo or redo here.",
    )
}
