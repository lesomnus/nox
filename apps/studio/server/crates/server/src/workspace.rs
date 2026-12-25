//! Path resolution: one real file has exactly one canonical path, inside the workspace root.

use std::io;
use std::path::{Component, Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::{Code, Failure, Outcome};

/// Same as `revision()` in `apps/studio/src/source/tsx.ts`.
pub fn revision(source: &str) -> String {
    hex::encode(Sha256::digest(source.as_bytes()))
}

pub const STATE_DIR: &str = ".nox-studio";
const PRIVATE_DIRS: [&str; 3] = [".git", "node_modules", STATE_DIR];

pub struct Workspace {
    root: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Location {
    pub path: PathBuf,
    /// Relative to the workspace root, with `/` separators.
    pub relative: String,
}

fn outside() -> Failure {
    Failure::new(
        Code::PathOutsideWorkspace,
        "The path is outside the workspace.",
    )
}

impl Workspace {
    pub fn new(root: &Path) -> io::Result<Self> {
        let root = root.canonicalize()?;
        if !root.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotADirectory,
                "the workspace root is not a directory",
            ));
        }
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Resolves a client-supplied path (relative to the root, or absolute inside it).
    pub fn resolve(&self, raw: &str) -> Outcome<Location> {
        if raw.is_empty() || raw.contains('\0') {
            return Err(Failure::new(Code::InvalidRequest, "Invalid path."));
        }
        let joined = self.root.join(raw);
        // Refuse a lexical escape first so that the answer does not reveal what exists outside.
        let mut depth = PathBuf::new();
        for part in joined.components() {
            match part {
                Component::ParentDir => {
                    depth.pop();
                }
                Component::CurDir => {}
                other => depth.push(other),
            }
        }
        if !depth.starts_with(&self.root) {
            return Err(outside());
        }
        let path = joined.canonicalize().map_err(|error| match error.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => {
                Failure::new(Code::DocumentMissing, "The file does not exist.")
            }
            _ => Failure::io("resolve the path", &error),
        })?;
        let inner = path.strip_prefix(&self.root).map_err(|_| outside())?;
        let mut parts = Vec::new();
        for part in inner.components() {
            let part = part.as_os_str().to_str().ok_or_else(|| {
                Failure::new(Code::UnsupportedFile, "The path is not valid Unicode.")
            })?;
            if PRIVATE_DIRS.contains(&part) {
                return Err(Failure::new(
                    Code::UnsupportedFile,
                    format!("Files in {part} cannot be edited."),
                ));
            }
            parts.push(part);
        }
        if path.extension().is_none_or(|e| e != "tsx") || !path.is_file() {
            return Err(Failure::new(
                Code::UnsupportedFile,
                "Only TSX files can be opened.",
            ));
        }
        let location = Location {
            relative: parts.join("/"),
            path,
        };
        self.verify(&location.path)?;
        Ok(location)
    }

    /// Checks that an opened path still leads to that very file and to no other name.
    ///
    /// A directory on the way may have become a symbolic link. A second hard link would be the
    /// same file under another document ID, and replacing the file would break the link.
    pub fn verify(&self, path: &Path) -> Outcome<()> {
        let same = path.canonicalize().is_ok_and(|now| now == path);
        let metadata = path.metadata().ok().filter(|m| same && m.is_file());
        let Some(metadata) = metadata else {
            return Err(Failure::new(
                Code::DocumentMissing,
                "The file does not exist.",
            ));
        };
        #[cfg(unix)]
        if std::os::unix::fs::MetadataExt::nlink(&metadata) > 1 {
            return Err(Failure::new(
                Code::HardLinked,
                "The file has more than one hard link and cannot be edited safely.",
            ));
        }
        #[cfg(not(unix))]
        let _ = metadata;
        Ok(())
    }
}
