//! File primitives. A trait so that tests can fail a chosen write.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub trait Disk: Send + Sync {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>>;

    /// Writes durable content next to `target` with the target's permissions, without touching
    /// the target. The result is on the same file system, so `publish` is a plain rename.
    fn stage(&self, target: &Path, bytes: &[u8]) -> io::Result<PathBuf>;

    /// Atomically replaces `target` with a staged file.
    fn publish(&self, staged: &Path, target: &Path) -> io::Result<()>;

    fn discard(&self, staged: &Path) -> io::Result<()>;
}

pub struct RealDisk;

pub(crate) fn directory(path: &Path) -> io::Result<&Path> {
    path.parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "path has no parent"))
}

pub(crate) fn sync_directory(path: &Path) -> io::Result<()> {
    if cfg!(unix) {
        File::open(path)?.sync_all()?;
    }
    Ok(())
}

impl Disk for RealDisk {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        fs::read(path)
    }

    fn stage(&self, target: &Path, bytes: &[u8]) -> io::Result<PathBuf> {
        let permissions = fs::metadata(target)?.permissions();
        let mut file = tempfile::Builder::new()
            .prefix(".nox-")
            .suffix(".tmp")
            .tempfile_in(directory(target)?)?;
        file.write_all(bytes)?;
        file.as_file().set_permissions(permissions)?;
        file.as_file().sync_all()?;
        let (_, path) = file.keep().map_err(|e| e.error)?;
        Ok(path)
    }

    fn publish(&self, staged: &Path, target: &Path) -> io::Result<()> {
        fs::rename(staged, target)?;
        // The rename already happened. Failing here would report a write that did take effect.
        let _ = directory(target).and_then(sync_directory);
        Ok(())
    }

    fn discard(&self, staged: &Path) -> io::Result<()> {
        match fs::remove_file(staged) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }
}
