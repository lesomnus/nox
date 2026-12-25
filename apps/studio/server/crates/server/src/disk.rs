//! File primitives. A trait so that tests can fail a chosen write.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::Path;

pub trait Disk: Send + Sync {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>>;

    /// Writes durable content to `staged`, a new file next to `target` that gets the target's
    /// permissions. The target is not touched.
    fn stage(&self, target: &Path, staged: &Path, bytes: &[u8]) -> io::Result<()>;

    /// Atomically replaces `target` with a staged file.
    fn publish(&self, staged: &Path, target: &Path) -> io::Result<()>;

    fn discard(&self, staged: &Path) -> io::Result<()>;

    /// Writes a file that must not exist yet.
    fn create(&self, target: &Path, bytes: &[u8]) -> io::Result<()>;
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

    fn stage(&self, target: &Path, staged: &Path, bytes: &[u8]) -> io::Result<()> {
        let permissions = fs::metadata(target)?.permissions();
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(staged)?;
        file.write_all(bytes)?;
        file.set_permissions(permissions)?;
        file.sync_all()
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

    fn create(&self, target: &Path, bytes: &[u8]) -> io::Result<()> {
        // Never follows a link and never replaces anything, even one made a moment ago.
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)?;
        if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
            let _ = fs::remove_file(target);
            return Err(error);
        }
        let _ = directory(target).and_then(sync_directory);
        Ok(())
    }
}
