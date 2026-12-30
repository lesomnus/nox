//! Writing several files as one step, and putting things right after an interruption.
//!
//! The journal names the prepared files before they exist and is removed after the last file was
//! replaced. Replacing a file consumes its prepared file, so a prepared file that is left over
//! proves that the write did not finish. `recover` then restores the files that were already
//! replaced. PROTOCOL.md describes the procedure.
//!
//! One file needs no journal, because replacing it is one step. Only the name of its prepared file
//! is noted, so that an interruption does not leave it behind.

use std::fs::{self, File, TryLockError};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::disk::{Disk, sync_directory};
use crate::error::Code;
use crate::studio::secret;
use crate::workspace::{Workspace, revision};

const VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Relative to the workspace root.
    pub path: String,
    /// The name of the prepared file, in the same directory.
    pub staged: String,
    pub before: String,
    pub after_revision: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Record {
    version: u32,
    pub files: Vec<Entry>,
}

impl Record {
    pub fn new(files: Vec<Entry>) -> Self {
        Self {
            version: VERSION,
            files,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Recovered {
    /// The file had been replaced and has its old content again.
    Restored,
    /// The file had not been replaced yet.
    Unchanged,
    /// The write had finished; only the journal was left.
    Completed,
    /// Something else saved the file since. It was left alone.
    External,
    Missing,
}

pub type Recovery = Vec<(String, Recovered)>;

/// The names of prepared files that are not in the journal. They need not survive a power failure:
/// a file that is left over does no harm.
#[derive(Clone)]
pub struct Notes {
    directory: PathBuf,
}

impl Notes {
    /// Before the prepared file exists. `path` is relative to the workspace root.
    pub fn add(&self, staged: &str, path: &str) {
        let _ = fs::write(self.directory.join(staged), path);
    }

    pub fn remove(&self, staged: &str) {
        let _ = fs::remove_file(self.directory.join(staged));
    }

    /// Removes the prepared files that an earlier run left behind.
    pub fn sweep(&self, disk: &dyn Disk, workspace: &Workspace) {
        for note in fs::read_dir(&self.directory)
            .into_iter()
            .flatten()
            .flatten()
        {
            let name = note.file_name();
            let staged = name.to_str().filter(|n| is_staged(n));
            if let (Some(staged), Ok(path)) = (staged, fs::read_to_string(note.path())) {
                let path = workspace.root().join(path);
                if workspace.verify(&path).is_ok() {
                    let _ = disk.discard(&path.with_file_name(staged));
                }
            }
            let _ = fs::remove_file(note.path());
        }
    }
}

/// A new name for a prepared file.
pub fn staged_name() -> io::Result<String> {
    Ok(format!(".nox-{}.tmp", secret()?))
}
fn is_staged(name: &str) -> bool {
    let unique = name
        .strip_prefix(".nox-")
        .and_then(|n| n.strip_suffix(".tmp"));
    unique.is_some_and(|u| !u.is_empty() && u.bytes().all(|b| b.is_ascii_hexdigit()))
}

pub struct Journal {
    directory: PathBuf,
    /// Held as long as the server runs, so that two servers never share a workspace.
    _lock: File,
}

impl Journal {
    /// Waits up to `patience` for a server that is about to end.
    pub fn open(directory: &Path, patience: Duration) -> io::Result<Self> {
        fs::create_dir_all(directory)?;
        let ignore = directory.join(".gitignore");
        if !ignore.exists() {
            fs::write(ignore, "*\n")?;
        }
        let lock = File::create(directory.join("server.lock"))?;
        let started = Instant::now();
        loop {
            match lock.try_lock() {
                Ok(()) => break,
                Err(TryLockError::WouldBlock) if started.elapsed() < patience => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                Err(TryLockError::WouldBlock) => {
                    return Err(io::Error::new(
                        io::ErrorKind::ResourceBusy,
                        "another edit server is running for this workspace",
                    ));
                }
                Err(TryLockError::Error(e)) => return Err(e),
            }
        }
        fs::create_dir_all(directory.join("staged"))?;
        Ok(Self {
            directory: directory.to_owned(),
            _lock: lock,
        })
    }

    pub fn notes(&self) -> Notes {
        Notes {
            directory: self.directory.join("staged"),
        }
    }

    fn path(&self) -> PathBuf {
        self.directory.join("journal.json")
    }

    pub fn load(&self) -> io::Result<Option<Record>> {
        let bytes = match fs::read(self.path()) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let unusable = |why: String| {
            let path = self.path();
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("the journal {} cannot be used: {why}", path.display()),
            )
        };
        let record: Record = serde_json::from_slice(&bytes).map_err(|e| unusable(e.to_string()))?;
        if record.version != VERSION {
            return Err(unusable(format!("version {}", record.version)));
        }
        Ok(Some(record))
    }

    pub fn begin(&self, record: &Record) -> io::Result<()> {
        let temporary = self.directory.join("journal.tmp");
        let mut file = File::create(&temporary)?;
        file.write_all(&serde_json::to_vec(record)?)?;
        file.sync_all()?;
        fs::rename(temporary, self.path())?;
        sync_directory(&self.directory)
    }

    pub fn finish(&self) -> io::Result<()> {
        match fs::remove_file(self.path()) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        sync_directory(&self.directory)
    }

    /// Ends the write described by `record`, whatever state it is in. It can be repeated after
    /// a failure at any point: prepared files are removed only after everything was restored.
    pub fn recover(
        &self,
        disk: &dyn Disk,
        workspace: &Workspace,
        record: &Record,
    ) -> io::Result<Recovery> {
        let mut unfinished = false;
        let mut found = Vec::new();
        for file in &record.files {
            let path = workspace.root().join(&file.path);
            unfinished |= path.with_file_name(&file.staged).try_exists()?;
            let state = match workspace.verify(&path) {
                Err(failure) if failure.code == Code::DocumentMissing => Recovered::Missing,
                // A second hard link does not keep a replaced file from being restored.
                _ => {
                    let bytes = disk.read(&path)?;
                    match std::str::from_utf8(&bytes) {
                        Ok(text) if text == file.before => Recovered::Unchanged,
                        Ok(text) if revision(text) == file.after_revision => Recovered::Completed,
                        _ => Recovered::External,
                    }
                }
            };
            found.push((file, path, state));
        }
        for (file, path, state) in &mut found {
            if unfinished && *state == Recovered::Completed {
                let restoring = path.with_file_name(format!("{}.restore.tmp", file.staged));
                disk.discard(&restoring)?;
                disk.stage(path, &restoring, file.before.as_bytes())?;
                disk.publish(&restoring, path)?;
                *state = Recovered::Restored;
            }
        }
        for (file, path, _) in &found {
            disk.discard(&path.with_file_name(&file.staged))?;
        }
        self.finish()?;
        Ok(found
            .into_iter()
            .map(|(file, _, state)| (file.path.clone(), state))
            .collect())
    }
}
