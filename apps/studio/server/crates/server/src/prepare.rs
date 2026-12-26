//! Writing new content to the disk before a request has the lock.
//!
//! The content of a file has to be on the disk before the file is replaced with it, and the disk
//! can take long for that while other programs write a lot. Every other request would wait for the
//! lock meanwhile. So the server works out beforehand what a request is going to save, and flushes
//! that into a temporary file next to its target. The request then only renames it. If it saves
//! something else in the end, it prepares its own file, and this one is removed.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::Arc;

use crate::disk::Disk;
use crate::documents::SOURCE_LIMIT;
use crate::engine_api::{EditCommand, Engine, Scope, guarded};
use crate::journal::{Notes, staged_name};
use crate::protocol::{Edit, Envelope, Request};
use crate::studio::Core;
use crate::tasks::scope_of_run;

/// New content of a document in a temporary file next to it.
pub(crate) struct Prepared {
    pub document: String,
    pub text: String,
    pub staged: String,
    path: PathBuf,
}

enum Content {
    Text(String),
    Edits(Scope, Vec<EditCommand>),
}

struct Plan {
    document: String,
    path: PathBuf,
    relative: String,
    source: String,
    content: Content,
}

/// What a request is going to save, with everything that is needed to prepare it without the lock.
pub(crate) struct Plans {
    files: Vec<Plan>,
    engine: Arc<dyn Engine>,
    disk: Arc<dyn Disk>,
    notes: Notes,
}

/// The request, if it is one that saves. Most are not, and need not be read twice.
pub(crate) fn saving(body: &[u8]) -> Option<Request> {
    let names: [&[u8]; 3] = [b"document.save", b"task.run", b"task.commit"];

    let named = |name: &&[u8]| {
        let mut parts = body.windows(name.len());
        parts.any(|part| part == *name)
    };
    if !names.iter().any(named) {
        return None;
    }
    let envelope: Envelope = serde_json::from_slice(body).ok()?;
    Some(envelope.request).filter(|request| {
        matches!(
            request,
            Request::DocumentSave(_) | Request::TaskRun(_) | Request::TaskCommit(_)
        )
    })
}

impl Core {
    /// Nothing here has to be right. A request that is refused later has prepared for nothing.
    pub(crate) fn plan(&self, key: &str, request: Request) -> Option<Plans> {
        if self.interrupted.is_some() {
            return None;
        }
        let caller = &self.sessions.iter().find(|s| s.key == key)?.id;
        let mut contents = BTreeMap::new();
        match request {
            Request::DocumentSave(save) => {
                contents.insert(save.document, Content::Text(save.source));
            }
            Request::TaskCommit(commit) => {
                let task = self.tasks.get(&commit.task).ok()?;
                for (document, text) in task.texts_for(caller) {
                    contents.insert(document, Content::Text(text));
                }
            }
            Request::TaskRun(run) => {
                let documents: BTreeSet<_> = run.edits.iter().map(|e| &e.document).collect();
                for document in documents {
                    let edits: Vec<&Edit> = run
                        .edits
                        .iter()
                        .filter(|e| e.document == *document)
                        .collect();
                    let current = &self.documents.get(document)?.revision;
                    if edits.iter().any(|e| e.revision != *current) {
                        return None;
                    }
                    let scope = scope_of_run(&run.edits, &edits, document)?;
                    let commands = edits.iter().map(|e| e.command.clone()).collect();
                    contents.insert(document.clone(), Content::Edits(scope, commands));
                }
            }
            _ => return None,
        }
        let mut files = Vec::new();
        for (id, content) in contents {
            let document = self.documents.get(&id)?;
            // Somebody else has the file, so nothing is going to be saved.
            if self.leases.get(&id).is_some_and(|l| l.owner != *caller)
                && matches!(content, Content::Edits(..))
            {
                return None;
            }
            self.workspace.verify(&document.path).ok()?;
            files.push(Plan {
                document: id,
                path: document.path.clone(),
                relative: document.relative.clone(),
                source: document.source.clone(),
                content,
            });
        }
        Some(Plans {
            files,
            engine: self.engine.clone(),
            disk: self.disk.clone(),
            notes: self.journal.notes(),
        })
    }
}

impl Plans {
    pub(crate) fn prepare(&self) -> Vec<Prepared> {
        let mut prepared = Vec::new();
        for file in &self.files {
            let text = match &file.content {
                Content::Text(text) => text.clone(),
                Content::Edits(scope, commands) => {
                    let edit = || {
                        self.engine
                            .edit(&file.source, &file.relative, scope, commands)
                    };
                    match guarded(edit) {
                        Ok(Ok(edited)) => edited.source,
                        _ => break,
                    }
                }
            };
            if text == file.source || text.len() > SOURCE_LIMIT {
                continue;
            }
            let Ok(staged) = staged_name() else { break };
            self.notes.add(&staged, &file.relative);
            let target = Prepared {
                document: file.document.clone(),
                path: file.path.with_file_name(&staged),
                staged,
                text,
            };
            let written = self
                .disk
                .stage(&file.path, &target.path, target.text.as_bytes());
            if written.is_err() {
                // The request tries it again and tells about it.
                self.discard(vec![target]);
                break;
            }
            prepared.push(target);
        }
        prepared
    }

    /// Removes what was not needed.
    pub(crate) fn discard(&self, prepared: Vec<Prepared>) {
        for file in prepared {
            if self.disk.discard(&file.path).is_ok() {
                self.notes.remove(&file.staged);
            }
        }
    }
}
