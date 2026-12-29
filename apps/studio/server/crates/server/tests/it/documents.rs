use std::fs;
use std::io;
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::Path;
use std::sync::{Arc, Mutex};

use nox_studio_server::disk::{Disk, RealDisk};
use serde_json::{Value, json};

use crate::support::*;

fn leftovers(directory: &Path) -> usize {
    fs::read_dir(directory)
        .unwrap()
        .filter(|e| {
            let name = e.as_ref().unwrap().file_name();
            name.to_str().unwrap().ends_with(".tmp")
        })
        .count()
}

/// Replaces a file the way IDEs do.
fn replace(path: &Path, source: &str) {
    let temporary = path.with_extension("swp");
    write(&temporary, source);
    fs::rename(temporary, path).unwrap();
}

#[tokio::test]
async fn every_alias_of_a_file_is_the_same_document() {
    let server = Server::start(&[("app/card.tsx", "one")]).await;
    symlink("card.tsx", server.path("app/link.tsx")).unwrap();
    symlink("app", server.path("alias")).unwrap();
    let a = server.client("human").await;
    let first = a.open("app/card.tsx").await;
    let absolute = server.path("app/card.tsx").canonicalize().unwrap();
    for path in [
        "./app/../app/card.tsx",
        "app/link.tsx",
        "alias/card.tsx",
        "alias/link.tsx",
        absolute.to_str().unwrap(),
    ] {
        assert_eq!(a.open(path).await.id, first.id, "{path}");
    }
    let state = a.ok("state.read", json!({})).await;
    assert_eq!(state["documents"].as_array().unwrap().len(), 1);
    assert_eq!(state["documents"][0]["path"], "app/card.tsx");

    // Saving through an alias keeps the link and changes the file it leads to.
    a.save(&a.open("app/link.tsx").await, "two").await;
    assert_eq!(server.text("app/card.tsx"), "two");
    assert!(server.path("app/link.tsx").is_symlink());
}

#[tokio::test]
async fn links_cannot_lead_outside_or_split_a_file_into_two_documents() {
    let outside = workspace(&[("secret.tsx", "secret"), ("dir/card.tsx", "outside")]);
    let server = Server::start(&[("app/card.tsx", "one"), ("node_modules/x/a.tsx", "x")]).await;
    symlink(outside.path().join("secret.tsx"), server.path("leak.tsx")).unwrap();
    symlink("node_modules/x", server.path("x")).unwrap();
    let a = server.client("human").await;
    let open = |path: &str| a.err("document.open", json!({ "path": path }));
    assert_eq!(open("leak.tsx").await, "path_outside_workspace");
    assert_eq!(open("x/a.tsx").await, "unsupported_file");

    // A hard link is a second name that no path can reveal.
    let card = a.open("app/card.tsx").await;
    let stale = a.save_params(&card, "two").await;
    fs::hard_link(server.path("app/card.tsx"), server.path("twin.tsx")).unwrap();
    assert_eq!(open("twin.tsx").await, "hard_linked");
    assert_eq!(a.err("document.save", stale.clone()).await, "hard_linked");
    fs::remove_file(server.path("twin.tsx")).unwrap();

    // An opened path that is redirected later is not followed.
    fs::rename(server.path("app"), server.path("old")).unwrap();
    symlink(outside.path().join("dir"), server.path("app")).unwrap();
    assert_eq!(
        a.err("document.save", stale.clone()).await,
        "document_missing"
    );
    let text = fs::read_to_string(outside.path().join("dir/card.tsx")).unwrap();
    assert_eq!(text, "outside");
}

#[tokio::test]
async fn a_stale_request_never_overwrites_an_external_save() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let old = a.open("card.tsx").await;
    write(&server.path("card.tsx"), "from the IDE");
    // Checked against the disk, whether or not a notification has arrived.
    let reply = a
        .call("document.save", a.save_params(&old, "stale").await)
        .await;
    assert_eq!(reply["error"]["code"], "revision_conflict");
    assert_eq!(server.text("card.tsx"), "from the IDE");
    let latest = a.read(&old.id).await;
    assert_eq!(latest.source, "from the IDE");
    assert_eq!(reply["error"]["details"]["revision"], latest.revision);
    a.save(&latest, "two").await;
    assert_eq!(server.text("card.tsx"), "two");
}

/// Saves externally after the server prepared its write, right before it reads the file for the
/// given time.
struct RacingDisk {
    before_read: usize,
    /// None until the write is prepared.
    reads: Mutex<Option<usize>>,
}

impl Disk for RacingDisk {
    fn read(&self, path: &Path) -> std::io::Result<Vec<u8>> {
        if let Some(reads) = self.reads.lock().unwrap().as_mut() {
            *reads += 1;
            if *reads == self.before_read {
                fs::write(path, "from the IDE")?;
            }
        }
        RealDisk.read(path)
    }
    fn stage(&self, target: &Path, staged: &Path, bytes: &[u8]) -> std::io::Result<()> {
        self.reads.lock().unwrap().get_or_insert(0);
        RealDisk.stage(target, staged, bytes)
    }
    fn publish(&self, staged: &Path, target: &Path) -> std::io::Result<()> {
        RealDisk.publish(staged, target)
    }
    fn discard(&self, staged: &Path) -> std::io::Result<()> {
        RealDisk.discard(staged)
    }

    fn create(&self, target: &Path, bytes: &[u8]) -> io::Result<()> {
        RealDisk.create(target, bytes)
    }
}

#[tokio::test]
async fn an_external_save_during_a_write_wins() {
    // The request looks at the file before it checks the lease, before it writes, and right before
    // it replaces the file. The watcher can look in between, and then it is the one that finds the
    // save. The answer is the same.
    for before_read in 1..=3 {
        let dir = workspace(&[("card.tsx", "one")]);
        let disk = RacingDisk {
            before_read,
            reads: Mutex::default(),
        };
        let server = Server::with(dir, Arc::new(disk), |_| {}).await;
        let a = server.client("human").await;
        let document = a.open("card.tsx").await;
        let params = a.save_params(&document, "two").await;
        let code = a.err("document.save", params).await;
        assert_eq!(code, "revision_conflict", "{before_read}");
        assert_eq!(server.text("card.tsx"), "from the IDE");
        assert_eq!(leftovers(server.dir.path()), 0);
    }
}

#[tokio::test]
async fn concurrent_saves_of_one_document_are_serialized() {
    let server = Server::start(&[("card.tsx", "0")]).await;
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let token = a.acquire(&document.id).await;
    let saves = (1..=16).map(|i| {
        let params = json!({
            "document": document.id, "token": token,
            "baseRevision": document.revision, "source": i.to_string(),
        });
        a.call("document.save", params)
    });
    let replies = futures_util::future::join_all(saves).await;
    let won: Vec<_> = replies.iter().filter(|r| r["ok"] == true).collect();
    assert_eq!(won.len(), 1);
    assert_eq!(
        a.read(&document.id).await.revision,
        won[0]["result"]["revision"]
    );
}

#[tokio::test]
async fn saving_is_atomic_keeps_permissions_and_skips_unchanged_content() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let path = server.path("card.tsx");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o640)).unwrap();
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let before = fs::metadata(&path).unwrap();
    assert_eq!(a.save(&document, "one").await["changed"], false);
    let same = fs::metadata(&path).unwrap();
    assert_eq!(
        (before.ino(), before.mtime_nsec()),
        (same.ino(), same.mtime_nsec())
    );

    assert_eq!(a.save(&document, "two").await["changed"], true);
    let after = fs::metadata(&path).unwrap();
    assert_ne!(before.ino(), after.ino());
    assert_eq!(after.mode() & 0o777, 0o640);
    assert_eq!(leftovers(server.dir.path()), 0);
}

fn protect(path: &Path) {
    fs::set_permissions(path, fs::Permissions::from_mode(0o444)).unwrap();
}
async fn grant(client: &Client, document: &Document) -> Value {
    json!({ "document": document.id, "token": client.acquire(&document.id).await })
}
fn mode(path: &Path) -> u32 {
    fs::metadata(path).unwrap().mode() & 0o777
}

#[tokio::test]
async fn a_read_only_file_is_replaced_only_once_a_person_says_so() {
    let server = Server::start(&[("app/card.tsx", "one")]).await;
    let path = server.path("app/card.tsx");
    protect(&path);
    let a = server.client("human").await;
    let document = a.open("app/card.tsx").await;
    let params = a.save_params(&document, "two").await;
    let reply = a.call("document.save", params.clone()).await;
    assert_eq!(
        reply["error"],
        json!({
            "code": "read_only",
            "message": "card.tsx is read-only.",
            "details": { "document": document.id, "path": "app/card.tsx", "overwrite": true },
        })
    );
    assert_eq!(server.text("app/card.tsx"), "one");
    assert_eq!(leftovers(&server.path("app")), 0);

    let agreed = json!({ "document": document.id });
    let ai = server.client("ai").await;
    let refused = ai.err("document.overwrite", agreed.clone()).await;
    assert_eq!(refused, "forbidden");
    a.ok("document.overwrite", agreed).await;
    let entry = a.ok("document.save", params).await["entry"].clone();
    assert_eq!(server.text("app/card.tsx"), "two");
    assert_eq!(mode(&path), 0o444);

    // The answer counts for undo, but not for somebody else.
    let b = server.client("human").await;
    let now = b.read(&document.id).await;
    a.ok(
        "lease.release",
        json!({ "leases": [grant(&a, &document).await] }),
    )
    .await;
    let other = b.save_params(&now, "three").await;
    assert_eq!(b.err("document.save", other).await, "read_only");
    b.ok(
        "lease.release",
        json!({ "leases": [grant(&b, &document).await] }),
    )
    .await;
    let undo = json!({ "entry": entry, "leases": [grant(&a, &document).await] });
    a.ok("history.undo", undo).await;
    assert_eq!(server.text("app/card.tsx"), "one");
    assert_eq!(mode(&path), 0o444);
}

#[tokio::test]
async fn an_agent_never_replaces_a_read_only_file() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let (a, ai) = (server.client("human").await, server.client("ai").await);
    let card = a.open("card.tsx").await;
    a.ok("document.overwrite", json!({ "document": card.id }))
        .await;
    let edit = json!([set(&card, "one", "two")]);

    // It hears of that with its first edit.
    protect(&server.path("card.tsx"));
    let task = begin(&a, &ai, &[&card]).await;
    let batch = json!({ "task": task, "edits": edit });
    assert_eq!(ai.err("task.batch", batch.clone()).await, "read_only");

    // The person agreed for their own edits, and not for those of the agent.
    let path = server.path("card.tsx");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    let done = ai.ok("task.batch", batch).await;
    let step = done["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;
    protect(&path);
    let commit = json!({ "task": task, "step": step });
    assert_eq!(a.err("task.commit", commit.clone()).await, "read_only");
    assert_eq!(server.text("card.tsx"), "one");

    // The draft is still there for a file that can be written.
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    a.ok("task.commit", commit).await;
    assert_eq!(server.text("card.tsx"), "two");
}

#[tokio::test]
async fn a_failed_write_leaves_the_old_file() {
    let disk = BrokenDisk::failing(1, false);
    let server = Server::with(workspace(&[("card.tsx", "one")]), disk, |_| {}).await;
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let params = a.save_params(&document, "two").await;
    assert_eq!(a.err("document.save", params.clone()).await, "io_error");
    assert_eq!(server.text("card.tsx"), "one");
    assert_eq!(leftovers(server.dir.path()), 0);
    a.ok("document.save", params).await;
    assert_eq!(server.text("card.tsx"), "two");
}

// The tests below wait for real notifications: they never call tick() or refresh().

#[tokio::test]
async fn watching_tells_own_saves_replacements_and_deletion_apart() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let mut events = a.subscribe().await;
    let document = a.open("card.tsx").await;
    a.save(&document, "own").await;
    replace(&server.path("card.tsx"), "replaced");
    // The own save is announced once, by the request that made it.
    let kinds = [
        events.wait("document.changed").await,
        events.wait("document.changed").await,
    ];
    assert_eq!(kinds[0]["origin"]["kind"], "save");
    assert_eq!(kinds[1]["origin"], json!({ "kind": "external" }));
    assert_eq!(kinds[1]["document"]["source"], "replaced");

    write(&server.path("card.tsx"), "in place");
    // Truncating and writing are two steps, and only the second one is told.
    let changed = events.wait("document.changed").await;
    assert_eq!(changed["origin"]["kind"], "external");
    assert_eq!(changed["document"]["source"], "in place");
}

#[tokio::test]
async fn a_file_is_empty_only_if_it_stays_so() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let preview = json!({ "document": document.id });
    write(&server.path("card.tsx"), "");
    assert_eq!(
        a.err("document.preview", preview.clone()).await,
        "document_missing"
    );
    write(&server.path("card.tsx"), "two");
    let shown = a.ok("document.preview", preview.clone()).await;
    assert_eq!(shown["source"], "two");

    write(&server.path("card.tsx"), "");
    server.studio.refresh();
    server.clock.advance(300);
    server.studio.tick();
    assert_eq!(a.ok("document.preview", preview).await["source"], "");
}

#[tokio::test]
async fn a_file_that_comes_back_quickly_was_not_deleted() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let mut events = a.subscribe().await;
    let document = a.open("card.tsx").await;
    let save = a.save_params(&document, "two").await;
    events.wait("lease.changed").await;
    let path = server.path("card.tsx");

    fs::remove_file(&path).unwrap();
    server.studio.refresh();
    assert_eq!(
        a.err("document.save", save.clone()).await,
        "document_missing"
    );
    server.clock.advance(200);
    server.studio.tick();
    replace(&path, "one");
    server.studio.refresh();
    // No event in between: the next one is the save.
    a.ok("document.save", save).await;
    let next = events.event().await;
    assert_eq!(next["data"]["origin"]["kind"], "save");

    fs::remove_file(&path).unwrap();
    server.studio.refresh();
    server.clock.advance(300);
    server.studio.tick();
    let deleted = events.wait("document.deleted").await;
    assert_eq!(deleted["document"], document.id);
    let state = a.ok("state.read", json!({})).await;
    assert_eq!(state["documents"][0]["deleted"], true);
    assert!(!path.exists());

    // It can be restored, even with the same content.
    write(&path, "two");
    let restored = events.wait("document.changed").await;
    assert_eq!(restored["origin"]["kind"], "external");
    assert_eq!(restored["document"]["deleted"], false);
}

#[tokio::test]
async fn polling_finds_a_change_whose_notification_was_lost() {
    let server = Server::start(&[("app/card.tsx", "one")]).await;
    let a = server.client("human").await;
    let document = a.open("app/card.tsx").await;
    // Replacing the directory silently ends its watch.
    fs::rename(server.path("app"), server.path("old")).unwrap();
    fs::create_dir(server.path("app")).unwrap();
    write(&server.path("app/card.tsx"), "two");
    server.clock.advance(2_000);
    server.studio.tick();
    let state = a.ok("state.read", json!({})).await;
    assert_eq!(state["documents"][0]["id"], document.id);
    assert_eq!(state["documents"][0]["source"], "two");
}

#[tokio::test]
async fn the_list_has_what_can_be_opened_and_says_why_something_cannot() {
    let screen = "export default function Screen() { return null }";
    let dir = workspace(&[
        ("src/home.tsx", screen),
        (
            "src/pages/named.tsx",
            "function A() {}\nexport { A as default };",
        ),
        ("src/again.tsx", "export {\n  default,\n} from \"./home\";"),
        ("src/list.tsx", "export { type Row, List, useRows };"),
        (
            "src/panel.tsx",
            "export async function load() {}\nexport const Panel = 1;",
        ),
        (
            "src/part.tsx",
            "export type Part = 1; export function usePart() {} // the default\nexport { type Row };\nconst exported = Part;",
        ),
        (
            "src/home.stories.tsx",
            "export default { title: \"Home\" };",
        ),
        ("src/twin.tsx", screen),
        ("src/theme.ts", screen),
        ("node_modules/x/a.tsx", screen),
        ("dist/a.tsx", screen),
        ("made/a.tsx", screen),
        (".hidden/a.tsx", screen),
        (".gitignore", "made/\n"),
        ("studio/src/app.tsx", screen),
        ("studio/fixtures/a.tsx", screen),
        ("studio/srcs/a.tsx", screen),
    ]);
    let outside = workspace(&[("secret.tsx", screen)]);
    symlink(outside.path().join("secret.tsx"), dir.path().join("a.tsx")).unwrap();
    symlink(outside.path(), dir.path().join("linked")).unwrap();
    fs::hard_link(dir.path().join("src/twin.tsx"), dir.path().join("twin.txt")).unwrap();
    let server = Server::with(dir, Arc::new(RealDisk), |settings| {
        settings.own = vec!["studio/src".into(), "nowhere".into(), "..".into()];
    })
    .await;
    let a = server.client("human").await;
    let list = a.ok("workspace.list", json!({})).await;
    assert_eq!(list["truncated"], false);
    let none = "It exports no component.";
    assert_eq!(
        list["files"],
        json!([
            { "path": "src/again.tsx", "screen": true },
            { "path": "src/home.stories.tsx", "problem": "It describes stories for Storybook, not a screen." },
            { "path": "src/home.tsx", "screen": true },
            { "path": "src/list.tsx" },
            { "path": "src/pages/named.tsx", "screen": true },
            { "path": "src/panel.tsx" },
            { "path": "src/part.tsx", "problem": none },
            { "path": "src/twin.tsx", "problem": "The file has more than one hard link and cannot be edited safely." },
            { "path": "studio/fixtures/a.tsx", "screen": true },
            { "path": "studio/srcs/a.tsx", "screen": true },
        ])
    );
    let reply = a
        .call("document.open", json!({ "path": "studio/src/app.tsx" }))
        .await;
    assert_eq!(reply["error"]["code"], "unsupported_file");
    assert_eq!(
        reply["error"]["message"],
        "Files in studio/src are part of Nox Studio itself."
    );
    // Left out of the list, but nothing forbids it.
    a.open("made/a.tsx").await;

    // The list follows the disk.
    write(&server.path("src/part.tsx"), screen);
    fs::remove_file(server.path("src/again.tsx")).unwrap();
    let list = a.ok("workspace.list", json!({})).await;
    let files = list["files"].as_array().unwrap();
    assert_eq!(files.len(), 9);
    assert!(files.contains(&json!({ "path": "src/part.tsx", "screen": true })));
}

#[tokio::test]
async fn a_person_can_add_a_file() {
    let source = "export default function Orders() {\n  return null;\n}\n";
    let server = Server::start(&[("app/card.tsx", "one")]).await;
    let a = server.client("human").await;
    let made = a
        .ok(
            "document.create",
            json!({ "path": "app/orders.tsx", "source": source }),
        )
        .await;
    assert_eq!(made["document"]["path"], "app/orders.tsx");
    assert_eq!(made["document"]["source"], source);
    assert_eq!(server.text("app/orders.tsx"), source);

    // Nothing is ever replaced, whoever wrote it.
    let again = json!({ "path": "app/card.tsx", "source": "two" });
    assert_eq!(a.err("document.create", again).await, "already_exists");
    symlink("nowhere.tsx", server.path("app/dangling.tsx")).unwrap();
    let dangling = json!({ "path": "app/dangling.tsx", "source": "two" });
    assert_eq!(a.err("document.create", dangling).await, "already_exists");
    assert_eq!(server.text("app/card.tsx"), "one");
    assert!(!server.path("app/nowhere.tsx").exists());

    let ai = server.client("ai").await;
    let other = json!({ "path": "app/ai.tsx", "source": source });
    assert_eq!(ai.err("document.create", other).await, "forbidden");
}

#[tokio::test]
async fn a_new_file_stays_inside_the_workspace() {
    let outside = workspace(&[("dir/card.tsx", "outside")]);
    let server = Server::start(&[("app/card.tsx", "one"), (".git/x.tsx", "x")]).await;
    symlink(outside.path().join("dir"), server.path("out")).unwrap();
    let a = server.client("human").await;
    for (path, code) in [
        ("../a.tsx", "path_outside_workspace"),
        ("app/../../a.tsx", "path_outside_workspace"),
        ("/tmp/a.tsx", "path_outside_workspace"),
        ("out/a.tsx", "path_outside_workspace"),
        (".git/a.tsx", "unsupported_file"),
        ("missing/a.tsx", "document_missing"),
        ("app/a.ts", "invalid_request"),
        ("app/.a.tsx", "invalid_request"),
        ("app/.tsx", "invalid_request"),
        ("app/a b.tsx", "invalid_request"),
        ("app/a\\b.tsx", "invalid_request"),
        ("app/\u{0}.tsx", "invalid_request"),
        ("", "invalid_request"),
    ] {
        let params = json!({ "path": path, "source": "x" });
        assert_eq!(a.err("document.create", params).await, code, "{path:?}");
    }
    assert!(!outside.path().join("dir/a.tsx").exists());
}
