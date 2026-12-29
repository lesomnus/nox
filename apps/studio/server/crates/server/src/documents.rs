//! Open TSX documents and their synchronization with the disk.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::disk::sync_directory;
use crate::engine_api::{Engine, Model, Shown, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::history::FileChange;
use crate::journal::{Entry, Record, Recovered, Recovery, staged_name};
use crate::protocol::{DocumentCreate, DocumentOverwrite, NewFile, SessionKind};
use crate::studio::{Actor, Core};
use crate::workspace::{Location, revision};

/// The largest source a document may have, in bytes.
pub const SOURCE_LIMIT: usize = 2 * 1024 * 1024;

pub struct Document {
    pub id: String,
    pub path: PathBuf,
    pub relative: String,
    /// The last content seen on disk.
    pub source: String,
    pub revision: String,
    pub presence: Presence,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Presence {
    Present,
    /// Not there at this time. Some programs save by removing and recreating the file, so it
    /// only counts as deleted after a grace period.
    Missing {
        since: u64,
    },
    Deleted,
}

impl Document {
    pub fn view(&self) -> Value {
        json!({
            "id": self.id,
            "path": self.relative,
            "revision": self.revision,
            "source": self.source,
            "deleted": self.presence == Presence::Deleted,
        })
    }
}

pub type Documents = BTreeMap<String, Document>;

/// How many models are kept: the versions before and after a few edits.
const MODEL_LIMIT: usize = 8;

/// The latest models, by revision and file.
#[derive(Default)]
pub struct Models(RefCell<VecDeque<Known>>);

struct Known {
    revision: String,
    file: String,
    model: Arc<Model>,
    /// The code with the marks of the editor, if an edit gave it.
    preview: Option<Arc<str>>,
}

impl Models {
    fn find<T>(&self, revision: &str, file: &str, get: impl Fn(&Known) -> T) -> Option<T> {
        let models = self.0.borrow();
        let mut known = models.iter();
        let found = known.find(|k| k.revision == revision && k.file == file)?;
        Some(get(found))
    }

    fn keep(&self, known: Known) {
        let mut models = self.0.borrow_mut();
        models.retain(|k| k.revision != known.revision || k.file != known.file);
        models.push_front(known);
        models.truncate(MODEL_LIMIT);
    }
}

/// The ID is derived from the canonical path, so aliases collapse into one document and the ID
/// survives a restart.
pub(crate) fn document_id(relative: &str) -> String {
    let digest = hex::encode(Sha256::digest(relative.as_bytes()));
    format!("d-{}", &digest[..16])
}

pub struct Change {
    pub document: String,
    pub base_revision: String,
    pub after: String,
}

impl Core {
    fn load(&self, location: &Location) -> Outcome<String> {
        let interrupted = |r: &Record| r.files.iter().any(|f| f.path == location.relative);
        if self.interrupted.as_ref().is_some_and(interrupted) {
            return Err(Failure::new(
                Code::RecoveryPending,
                "An interrupted write to this file has not been undone yet.",
            ));
        }
        let bytes = self.disk.read(&location.path).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                Failure::new(Code::DocumentMissing, "The file does not exist.")
            } else {
                Failure::io("read the file", &e)
            }
        })?;
        check_size(bytes.len())?;
        String::from_utf8(bytes)
            .map_err(|_| Failure::new(Code::UnsupportedFile, "The file is not valid UTF-8."))
    }

    pub(crate) fn document(&self, id: &str) -> Outcome<&Document> {
        self.documents.get(id).ok_or_else(|| {
            Failure::new(
                Code::DocumentNotFound,
                "Open the document before using its ID.",
            )
        })
    }

    pub(crate) fn open_document(&mut self, raw: &str) -> Outcome<Value> {
        let location = self.workspace.resolve(raw)?;
        let id = document_id(&location.relative);
        if self.documents.contains_key(&id) {
            self.sync(&id)?;
        } else {
            let source = self.load(&location)?;
            let document = Document {
                id: id.clone(),
                revision: revision(&source),
                path: location.path,
                relative: location.relative,
                source,
                presence: Presence::Present,
            };
            let directory = document.path.parent().map(PathBuf::from);
            self.emit("document.opened", json!({ "document": document.view() }));
            self.documents.insert(id.clone(), document);
            if let Some(directory) = directory {
                self.watcher.watch(directory);
            }
        }
        self.read_document(&id)
    }

    /// Writes a new file and opens it. There is nothing to go back to, so the history has no
    /// entry for it.
    pub(crate) fn create_document(
        &mut self,
        actor: &Actor,
        params: &DocumentCreate,
    ) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a person can add a file.",
            ));
        }
        check_size(params.source.len())?;
        let target = self.workspace.vacant(&params.path)?;
        self.disk
            .create(&target, params.source.as_bytes())
            .map_err(|error| match error.kind() {
                io::ErrorKind::AlreadyExists => Failure::new(
                    Code::AlreadyExists,
                    format!("{} exists already.", params.path),
                ),
                _ => Failure::io("write the file", &error),
            })?;
        self.open_document(&params.path)
    }

    /// Adds the file that a change comes with. False if it is there with the same content, or with
    /// another one that is `welcome` as well.
    pub(crate) fn add_file(&mut self, file: &NewFile, welcome: bool) -> Outcome<bool> {
        check_size(file.source.len())?;
        let target = self.workspace.vacant(&file.path)?;
        match self.disk.create(&target, file.source.as_bytes()) {
            Ok(()) => {
                // It is back as the history left it.
                let known = self.documents.values_mut().find(|d| d.path == target);
                if let Some(document) = known
                    && document.presence == Presence::Deleted
                    && document.source == file.source
                {
                    document.presence = Presence::Present;
                    let id = document.id.clone();
                    self.adopt(&id, file.source.clone(), json!({ "kind": "redo" }));
                }
                Ok(true)
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                let same = || {
                    self.disk
                        .read(&target)
                        .is_ok_and(|b| b == file.source.as_bytes())
                };
                if welcome || same() {
                    return Ok(false);
                }
                Err(Failure::new(
                    Code::AlreadyExists,
                    format!("{} exists already.", file.path),
                ))
            }
            Err(error) => Err(Failure::io("write the file", &error)),
        }
    }

    /// Removes such a file, unless somebody changed it, somebody else works on it or something uses
    /// it. Tells whether it is gone.
    pub(crate) fn take_file(&mut self, file: &NewFile, actor: &str) -> bool {
        let Ok(target) = self.workspace.vacant(&file.path) else {
            return false;
        };
        match self.disk.read(&target) {
            Err(error) => return error.kind() == io::ErrorKind::NotFound,
            Ok(bytes) if bytes != file.source.as_bytes() => return false,
            Ok(_) => {}
        }
        // It is removed by its name, so that has to be the file and not a link to one.
        if self.workspace.verify(&target).is_err() || self.workspace.is_imported(&target) {
            return false;
        }
        let open = self.documents.iter().find(|(_, d)| d.path == target);
        let open = open.map(|(id, _)| id.clone());
        if let Some(id) = &open
            && (self.leases.get(id).is_some_and(|l| l.owner != actor)
                || self.tasks.on(id).next().is_some())
        {
            return false;
        }
        let gone = self.disk.discard(&target).is_ok();
        // Nobody else took it away, so what the history knows about it stays true.
        if gone
            && let Some(id) = open
            && let Some(document) = self.documents.get_mut(&id)
        {
            document.presence = Presence::Deleted;
            self.emit("document.deleted", json!({ "document": id }));
            self.drop_lease(&id, "deleted");
        }
        gone
    }

    /// What the file of a change has now, if it is not the same any more.
    pub(crate) fn changed_file(&self, file: &NewFile) -> Option<String> {
        let target = self.workspace.vacant(&file.path).ok()?;
        let bytes = self.disk.read(&target).ok()?;
        let now = String::from_utf8_lossy(&bytes);
        (now != file.source).then(|| now.into_owned())
    }

    /// The latest content together with the engine's model of it.
    pub(crate) fn read_document(&mut self, id: &str) -> Outcome<Value> {
        self.sync(id)?;
        let document = self.document(id)?;
        let mut view = document.view();
        view["model"] = self.model_now(&document.source, &document.relative)?;
        Ok(json!({ "document": view }))
    }

    /// The model of any version. The latest ones are kept, because several requests ask for each.
    pub(crate) fn inspect(&self, source: &str, file: &str) -> Outcome<Arc<Model>> {
        let revision = revision(source);
        if let Some(known) = self.models.find(&revision, file, |k| k.model.clone()) {
            return Ok(known);
        }
        let model = Arc::new(guarded(|| self.engine.inspect(source, file))?);
        self.models.keep(Known {
            revision,
            file: file.to_owned(),
            model: model.clone(),
            preview: None,
        });
        Ok(model)
    }

    /// Takes over what an edit found out about its result.
    pub(crate) fn know(&self, source: &str, file: &str, shown: Shown) {
        self.models.keep(Known {
            revision: revision(source),
            file: file.to_owned(),
            model: Arc::new(shown.model),
            preview: Some(shown.preview.into()),
        });
    }

    /// A version as the development server should run it.
    pub(crate) fn marked(&self, source: &str, file: &str) -> Outcome<Arc<str>> {
        let known = (self.models).find(&revision(source), file, |k| k.preview.clone());
        match known.flatten() {
            Some(code) => Ok(code),
            None => Ok(guarded(|| self.engine.preview(source, file))?.into()),
        }
    }

    /// The file that a module of the app is, such as `/src/card`: its path and its source, which
    /// `own` can have by the ID of the document.
    pub(crate) fn file_of(
        &self,
        module: &str,
        own: &dyn Fn(&str) -> Option<String>,
    ) -> Option<(String, String)> {
        let module = module.trim_start_matches('/');
        let names = ["", "/index"].into_iter().flat_map(|index| {
            let ends = ["tsx", "ts", "jsx", "js"].into_iter();
            ends.map(move |end| format!("{module}{index}.{end}"))
        });
        for path in names {
            let id = document_id(&path);
            if let Some(source) = own(&id) {
                return Some((path, source));
            }
            let file = self.workspace.root().join(&path);
            let is_small = |m: std::fs::Metadata| m.is_file() && m.len() <= SOURCE_LIMIT as u64;
            if file.metadata().is_ok_and(is_small) {
                return Some((path, std::fs::read_to_string(file).ok()?));
            }
        }
        None
    }

    /// The engine for a version of a file that uses components of others, which can take more or less
    /// than the types of the app tell. Those are read some time after a change. `changed` is what a
    /// draft has of the other files.
    pub(crate) fn beside<'s>(
        &self,
        (source, file): (&str, &str),
        changed: impl IntoIterator<Item = (&'s str, &'s str)>,
    ) -> Outcome<Option<Arc<dyn Engine>>> {
        let changed: BTreeMap<_, _> = changed.into_iter().collect();
        let own = |id: &str| {
            let draft = changed.get(id).copied();
            let known =
                || Some(self.documents.get(id)?).filter(|d| d.presence == Presence::Present);
            Some(draft.or_else(|| Some(known()?.source.as_str()))?.to_owned())
        };
        let load = |module: &str| self.file_of(module, &own);
        guarded(|| self.engine.beside(source, file, &load))
    }

    /// The model of a version with the engine of `beside`. It is not kept, because it depends on
    /// other files.
    pub(crate) fn model_beside(
        &self,
        engine: Option<&Arc<dyn Engine>>,
        source: &str,
        file: &str,
    ) -> Outcome<Value> {
        match engine {
            Some(engine) => in_json(&guarded(|| engine.inspect(source, file))?),
            None => self.model(source, file),
        }
    }

    /// The model of a version next to what the other files have now.
    pub(crate) fn model_now(&self, source: &str, file: &str) -> Outcome<Value> {
        let beside = self.beside((source, file), [])?;
        self.model_beside(beside.as_ref(), source, file)
    }

    pub(crate) fn model(&self, source: &str, file: &str) -> Outcome<Value> {
        in_json(self.inspect(source, file)?.as_ref())
    }

    /// Compares the document with the disk and adopts whatever was saved outside the server.
    ///
    /// Only content decides what counts as an external change. The server's own saves and
    /// touched files read back as the known revision, whoever caused the notification.
    pub(crate) fn sync(&mut self, id: &str) -> Outcome<()> {
        let document = self.document(id)?;
        let location = Location {
            path: document.path.clone(),
            relative: document.relative.clone(),
        };
        let presence = document.presence;
        let loaded = self
            .workspace
            .verify(&location.path)
            .and_then(|()| self.load(&location));
        let source = match loaded {
            Ok(source) => source,
            Err(failure) => {
                if failure.code == Code::DocumentMissing {
                    self.missing(id);
                }
                return Err(failure);
            }
        };
        let restored = presence == Presence::Deleted;
        if source.is_empty() && self.being_written(id) {
            return Err(Failure::new(
                Code::DocumentMissing,
                "The file is empty at the moment, as when a program writes it.",
            ));
        }
        if let Some(document) = self.documents.get_mut(id) {
            document.presence = Presence::Present;
            if restored || source != document.source {
                self.adopt(id, source, json!({ "kind": "external" }));
                self.fence(id);
                self.forget_history(id);
            }
        }
        Ok(())
    }

    /// Whether a file that is empty now probably gets its content in a moment. Emptying and writing
    /// it are two steps for many programs. In between no draft would fit, and a preview would lose
    /// what somebody did in it.
    fn being_written(&mut self, id: &str) -> bool {
        let now = self.clock.now();
        let grace = self.settings.missing_grace;
        let Some(document) = self.documents.get_mut(id) else {
            return false;
        };
        if document.source.is_empty() {
            return false;
        }
        match document.presence {
            Presence::Present => {
                document.presence = Presence::Missing { since: now };
                true
            }
            Presence::Missing { since } => now.saturating_sub(since) < grace,
            Presence::Deleted => false,
        }
    }

    fn missing(&mut self, id: &str) {
        let now = self.clock.now();
        let grace = self.settings.missing_grace;
        let Some(document) = self.documents.get_mut(id) else {
            return;
        };
        match document.presence {
            Presence::Present => document.presence = Presence::Missing { since: now },
            Presence::Missing { since } if now.saturating_sub(since) >= grace => {
                document.presence = Presence::Deleted;
                self.emit("document.deleted", json!({ "document": id }));
                self.drop_lease(id, "deleted");
                self.forget_history(id);
            }
            Presence::Missing { .. } | Presence::Deleted => {}
        }
    }

    /// Reads documents again after a notification from the file system.
    pub(crate) fn refresh(&mut self) {
        for id in self.documents.keys().cloned().collect::<Vec<_>>() {
            // A document that cannot be read now fails again when it is used.
            let _ = self.sync(&id);
        }
    }

    pub(crate) fn settle_missing(&mut self) {
        let waiting = |d: &&Document| matches!(d.presence, Presence::Missing { .. });
        let ids: Vec<_> = self
            .documents
            .values()
            .filter(waiting)
            .map(|d| d.id.clone())
            .collect();
        for id in ids {
            let _ = self.sync(&id);
        }
    }

    /// Records new content and announces it.
    pub(crate) fn adopt(&mut self, id: &str, source: String, origin: Value) {
        let Some(document) = self.documents.get_mut(id) else {
            return;
        };
        let previous = std::mem::replace(&mut document.revision, revision(&source));
        let before = std::mem::replace(&mut document.source, source);
        let data = json!({
            "document": document.view(),
            "previousRevision": previous,
            "origin": origin,
        });
        self.emit("document.changed", data);
        let Some(document) = self.documents.get(id) else {
            return;
        };
        let shape = |source: &str| self.engine.shape(source, &document.relative);
        // One that cannot be told is told by the types of the app.
        let other = guarded(|| shape(&before) != shape(&document.source));
        if other.unwrap_or_default() {
            self.emit("components.changed", json!({ "document": id }));
        }
    }

    /// Refuses a file that somebody made read-only. Replacing it would work, because that is up to
    /// its folder, but it is not what they want. A person can say so once for their session. What an
    /// AI session wrote never replaces it, whoever saves that.
    pub(crate) fn expect_writable(&self, id: &str, author: &Actor) -> Outcome<()> {
        let document = self.document(id)?;
        let is_read_only = document
            .path
            .metadata()
            .is_ok_and(|m| m.permissions().readonly());
        let person = author.kind == SessionKind::Human;
        let agreed = (author.id.clone(), id.to_owned());
        if !is_read_only || (person && self.overwrites.contains(&agreed)) {
            return Ok(());
        }
        let name = document.relative.rsplit('/').next().unwrap_or_default();
        let message = if person {
            format!("{name} is read-only.")
        } else {
            format!("{name} is read-only, and a draft of an agent does not replace such a file.")
        };
        Err(Failure::new(Code::ReadOnly, message).with(json!({
            "document": id,
            "path": document.relative,
            "overwrite": person,
        })))
    }

    /// From now on this person's edits replace the file although it is read-only.
    pub(crate) fn allow_overwrite(
        &mut self,
        actor: &Actor,
        params: &DocumentOverwrite,
    ) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a person can replace a read-only file.",
            ));
        }
        self.document(&params.document)?;
        self.overwrites
            .insert((actor.id.clone(), params.document.clone()));
        Ok(json!({}))
    }

    /// Replaces all files or none. Returns the files that changed. `author` made the changes, which
    /// need not be who saves them.
    pub(crate) fn write(
        &mut self,
        changes: Vec<Change>,
        origin: Value,
        author: &Actor,
    ) -> Outcome<Vec<FileChange>> {
        for change in &changes {
            check_size(change.after.len())?;
            self.sync(&change.document)?;
        }
        let mut files = Vec::new();
        for change in changes {
            self.expect(&change.document, &change.base_revision)?;
            let document = self.document(&change.document)?;
            if document.source != change.after {
                files.push(FileChange {
                    document: change.document,
                    path: document.relative.clone(),
                    before: document.source.clone(),
                    after: change.after,
                    changes: None,
                });
            }
        }
        if files.is_empty() {
            return Ok(files);
        }
        for file in &files {
            self.expect_writable(&file.document, author)?;
        }
        if self.interrupted.is_some() {
            // There is one journal, and it is still needed.
            return Err(Failure::new(
                Code::RecoveryPending,
                "An earlier interrupted write has to be undone first.",
            ));
        }
        let notes = self.journal.notes();
        // Several files are one step only with the journal.
        let journaled = files.len() > 1;
        let mut entries = Vec::new();
        let mut waiting = BTreeSet::new();
        for file in &files {
            let staged = match self.take_prepared(file) {
                Some(name) => name,
                None => {
                    let name =
                        staged_name().map_err(|e| Failure::io("name a temporary file", &e))?;
                    if !journaled {
                        notes.add(&name, &file.path);
                    }
                    waiting.insert(name.clone());
                    name
                }
            };
            entries.push(Entry {
                path: file.path.clone(),
                staged,
                before: file.before.clone(),
                after_revision: revision(&file.after),
            });
        }
        let record = Record::new(entries);
        let begun = if journaled {
            self.journal
                .begin(&record)
                .map_err(|e| Failure::io("write the journal", &e))
        } else {
            Ok(())
        };
        let result = begun.and_then(|()| self.replace(&files, &record, &waiting));
        if let Err(failure) = result {
            let undone = self.journal.recover(&*self.disk, &self.workspace, &record);
            // A step can report an error after it took effect.
            let done = |r: &Recovery| r.iter().all(|(_, state)| *state == Recovered::Completed);
            if !undone.as_ref().is_ok_and(done) {
                if undone.is_err() {
                    self.interrupted = Some(record);
                } else {
                    record.files.iter().for_each(|f| notes.remove(&f.staged));
                }
                for file in &files {
                    // Announces an external save that got in the way.
                    let _ = self.sync(&file.document);
                }
                return Err(failure);
            }
        } else if journaled && self.journal.finish().is_err() {
            self.interrupted = Some(record.clone());
        }
        record.files.iter().for_each(|f| notes.remove(&f.staged));
        for file in &files {
            self.adopt(&file.document, file.after.clone(), origin.clone());
        }
        Ok(files)
    }

    /// The name of the file that was prepared for this change before the request had the lock.
    fn take_prepared(&mut self, file: &FileChange) -> Option<String> {
        let at = self
            .prepared
            .iter()
            .position(|p| p.document == file.document && p.text == file.after)?;
        Some(self.prepared.swap_remove(at).staged)
    }

    /// `waiting` are the names of the files that nobody has prepared yet.
    fn replace(
        &self,
        files: &[FileChange],
        record: &Record,
        waiting: &BTreeSet<String>,
    ) -> Outcome<()> {
        let root = self.workspace.root();
        for (file, entry) in files.iter().zip(&record.files) {
            if !waiting.contains(&entry.staged) {
                continue;
            }
            let path = root.join(&file.path);
            self.disk
                .stage(
                    &path,
                    &path.with_file_name(&entry.staged),
                    file.after.as_bytes(),
                )
                .map_err(|e| Failure::io("write in the folder of the file", &e))?;
        }
        for (file, entry) in files.iter().zip(&record.files) {
            let path = root.join(&file.path);
            // The last moment to notice an external save.
            let current = self
                .disk
                .read(&path)
                .map_err(|e| Failure::io("read the file", &e))?;
            if current != file.before.as_bytes() {
                return Err(conflict(
                    &file.document,
                    &revision(&String::from_utf8_lossy(&current)),
                ));
            }
            self.disk
                .publish(&path.with_file_name(&entry.staged), &path)
                .map_err(|e| Failure::io("replace the file", &e))?;
        }
        let directories: BTreeSet<_> = files
            .iter()
            .filter_map(|f| root.join(&f.path).parent().map(PathBuf::from))
            .collect();
        for directory in directories {
            if files.len() > 1 {
                // Before the journal goes. The files were replaced, so an error here is not one of
                // the write.
                let _ = sync_directory(&directory);
            } else {
                // Until then a power failure can bring back the version before, as a whole.
                let _ = self.settling.send(directory);
            }
        }
        Ok(())
    }

    pub(crate) fn expect(&self, id: &str, base: &str) -> Outcome<()> {
        let current = &self.document(id)?.revision;
        if current != base {
            return Err(conflict(id, current));
        }
        Ok(())
    }
}

fn conflict(document: &str, revision: &str) -> Failure {
    Failure::new(
        Code::RevisionConflict,
        "The source changed. Review the latest version before editing.",
    )
    .with(json!({ "document": document, "revision": revision }))
}

pub(crate) fn check_size(length: usize) -> Outcome<()> {
    if length > SOURCE_LIMIT {
        return Err(Failure::new(
            Code::PayloadTooLarge,
            "The source is larger than 2 MiB.",
        ));
    }
    Ok(())
}

pub(crate) fn in_json(model: &Model) -> Outcome<Value> {
    serde_json::to_value(model)
        .map_err(|_| Failure::new(Code::EngineFailed, "The engine returned an invalid model."))
}
