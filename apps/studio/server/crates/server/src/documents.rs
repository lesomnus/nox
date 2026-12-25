//! Open TSX documents and their synchronization with the disk.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::engine_api::guarded;
use crate::error::{Code, Failure, Outcome};
use crate::studio::Core;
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
}

impl Document {
    pub fn view(&self) -> Value {
        json!({
            "id": self.id,
            "path": self.relative,
            "revision": self.revision,
            "source": self.source,
        })
    }
}

pub type Documents = BTreeMap<String, Document>;

/// The ID is derived from the canonical path, so aliases collapse into one document and the ID
/// survives a restart.
fn document_id(relative: &str) -> String {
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
            };
            self.emit("document.opened", json!({ "document": document.view() }));
            self.documents.insert(id.clone(), document);
        }
        self.read_document(&id)
    }

    /// The latest content together with the engine's model of it.
    pub(crate) fn read_document(&mut self, id: &str) -> Outcome<Value> {
        self.sync(id)?;
        let document = self.document(id)?;
        let mut view = document.view();
        view["model"] = self.model(&document.source, &document.relative)?;
        Ok(json!({ "document": view }))
    }

    pub(crate) fn model(&self, source: &str, file: &str) -> Outcome<Value> {
        let model = guarded(|| self.engine.inspect(source, file))?;
        serde_json::to_value(model)
            .map_err(|_| Failure::new(Code::EngineFailed, "The engine returned an invalid model."))
    }

    /// Compares the document with the disk and adopts whatever was saved outside the server.
    pub(crate) fn sync(&mut self, id: &str) -> Outcome<()> {
        let document = self.document(id)?;
        let location = Location {
            path: document.path.clone(),
            relative: document.relative.clone(),
        };
        let source = self.load(&location)?;
        if source != document.source {
            self.adopt(id, source, json!({ "kind": "external" }));
        }
        Ok(())
    }

    /// Records new content and announces it.
    pub(crate) fn adopt(&mut self, id: &str, source: String, origin: Value) {
        let Some(document) = self.documents.get_mut(id) else {
            return;
        };
        let previous = std::mem::replace(&mut document.revision, revision(&source));
        document.source = source;
        let data = json!({
            "document": document.view(),
            "previousRevision": previous,
            "origin": origin,
        });
        self.emit("document.changed", data);
    }

    /// Checks every base revision against the disk, then writes.
    pub(crate) fn write(&mut self, changes: Vec<Change>, origin: Value) -> Outcome<()> {
        for change in &changes {
            check_size(change.after.len())?;
            self.sync(&change.document)?;
            let current = &self.document(&change.document)?.revision;
            if *current != change.base_revision {
                return Err(Failure::new(
                    Code::RevisionConflict,
                    "The source changed. Review the latest version before editing.",
                )
                .with(json!({ "document": change.document, "revision": current })));
            }
        }
        for change in changes {
            let path = self.document(&change.document)?.path.clone();
            let staged = self
                .disk
                .stage(&path, change.after.as_bytes())
                .map_err(|e| Failure::io("prepare the file", &e))?;
            if let Err(e) = self.disk.publish(&staged, &path) {
                let _ = self.disk.discard(&staged);
                return Err(Failure::io("replace the file", &e));
            }
            self.adopt(&change.document, change.after, origin.clone());
        }
        Ok(())
    }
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
