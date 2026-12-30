//! What a save does while it waits for the disk.

use std::io;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use nox_studio_server::disk::{Disk, RealDisk};
use serde_json::json;
use tokio::sync::Semaphore;

use crate::support::*;

/// A disk that takes as long to flush as the test wants.
struct SlowDisk {
    begun: Semaphore,
    go: Semaphore,
    flushes: AtomicUsize,
}

impl SlowDisk {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            begun: Semaphore::new(0),
            go: Semaphore::new(0),
            flushes: AtomicUsize::new(0),
        })
    }
}

impl Disk for SlowDisk {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        RealDisk.read(path)
    }
    fn stage(&self, target: &Path, staged: &Path, bytes: &[u8]) -> io::Result<()> {
        self.begun.add_permits(1);
        while self.go.try_acquire().map(|p| p.forget()).is_err() {
            std::thread::sleep(Duration::from_millis(2));
        }
        self.flushes.fetch_add(1, Ordering::SeqCst);
        RealDisk.stage(target, staged, bytes)
    }
    fn publish(&self, staged: &Path, target: &Path) -> io::Result<()> {
        RealDisk.publish(staged, target)
    }
    fn discard(&self, staged: &Path) -> io::Result<()> {
        RealDisk.discard(staged)
    }
    fn create(&self, target: &Path, bytes: &[u8]) -> io::Result<()> {
        RealDisk.create(target, bytes)
    }
}

fn hidden(server: &Server) -> usize {
    let staged = server.path(".nox-studio/staged").read_dir().unwrap();
    let files = server.dir.path().read_dir().unwrap();
    let is_left = |name: &str| name.starts_with(".nox-") && name.ends_with(".tmp");
    staged.count()
        + files
            .filter(|f| is_left(&f.as_ref().unwrap().file_name().to_string_lossy()))
            .count()
}

#[tokio::test(flavor = "multi_thread")]
async fn nobody_waits_while_the_disk_flushes_what_somebody_saves() {
    let disk = SlowDisk::new();
    let files = [("a.tsx", "gap=0"), ("b.tsx", "gap=0")];
    let server = Server::with(workspace(&files), disk.clone(), |_| {}).await;
    let (one, two) = (server.client("human").await, server.client("human").await);
    let (a, b) = (one.open("a.tsx").await, one.open("b.tsx").await);
    let task = begin(&one, &one, &[&b]).await;
    one.batch(&task, json!([set(&b, "gap=0", "gap=2")])).await;
    let run = json!({ "summary": "Set gap", "edits": [set(&a, "gap=0", "gap=1")] });
    let commit = json!({ "task": task, "step": 1, "shown": true });
    let save = one.save_params(&a, "gap=3").await;
    for (op, params) in [
        ("task.run", run),
        ("task.commit", commit),
        ("document.save", save),
    ] {
        let flushed = disk.flushes.load(Ordering::SeqCst);
        let mut params = params;
        if op == "document.save" {
            params["baseRevision"] = json!(one.read(&a.id).await.revision);
        }
        let saving = tokio::spawn(one.ok(op, params));
        disk.begun.acquire().await.unwrap().forget();
        // The other window is answered although the disk is not done.
        let read = two.ok("state.read", json!({}));
        tokio::time::timeout(Duration::from_secs(5), read)
            .await
            .unwrap_or_else(|_| panic!("{op} keeps the lock"));
        assert!(!saving.is_finished());
        disk.go.add_permits(1);
        saving.await.unwrap();
        assert_eq!(disk.flushes.load(Ordering::SeqCst), flushed + 1, "{op}");
        assert_eq!(hidden(&server), 0);
    }
    assert_eq!(
        (server.text("a.tsx"), server.text("b.tsx")),
        ("gap=3".into(), "gap=2".into())
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn what_was_prepared_for_an_older_version_is_not_saved() {
    let disk = SlowDisk::new();
    let server = Server::with(workspace(&[("a.tsx", "gap=0")]), disk.clone(), |_| {}).await;
    let one = server.client("human").await;
    let a = one.open("a.tsx").await;
    let run = json!({ "summary": "Set gap", "edits": [set(&a, "gap=0", "gap=1")] });
    let saving = tokio::spawn(one.err("task.run", run));
    disk.begun.acquire().await.unwrap().forget();
    write(&server.path("a.tsx"), "gap=0 from the IDE");
    disk.go.add_permits(1);
    assert_eq!(saving.await.unwrap(), "revision_conflict");
    assert_eq!(server.text("a.tsx"), "gap=0 from the IDE");
    assert_eq!(hidden(&server), 0);
}

#[tokio::test]
async fn a_prepared_file_that_was_left_behind_is_removed_at_the_next_start() {
    let server = Server::start(&[
        ("a.tsx", "one"),
        (".nox-0a.tmp", "two"),
        (".nox-0b.tmp", "mine"),
    ])
    .await;
    write(&server.path(".nox-studio/staged/.nox-0a.tmp"), "a.tsx");
    write(&server.path(".nox-studio/staged/other"), "a.tsx");
    let server = server.restart().await;
    assert!(!server.path(".nox-0a.tmp").exists());
    // Only what is noted.
    assert!(server.path(".nox-0b.tmp").exists());
    assert_eq!(server.text("a.tsx"), "one");
    assert_eq!(
        server
            .path(".nox-studio/staged")
            .read_dir()
            .unwrap()
            .count(),
        0
    );
}
