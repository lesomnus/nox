//! The history over a restart.

use std::fs::OpenOptions;
use std::io::Write;

use serde_json::{Value, json};

use crate::support::*;

const FILES: [(&str, &str); 2] = [("a.tsx", "gap=0"), ("b.tsx", "gap=0")];

/// The session of an earlier client, on a server that was started again.
async fn back(server: &Server, key: &str) -> Client {
    let mut client = server.client("human").await;
    let params = json!({ "kind": "human", "label": "test", "resume": key });
    let opened = client.ok("session.open", params).await;
    client.key = opened["key"].as_str().unwrap().into();
    client.session = opened["session"]["id"].as_str().unwrap().into();
    client
}
async fn history(client: &Client) -> Value {
    client.ok("state.read", json!({})).await["history"].clone()
}
fn ids(entries: &Value) -> Vec<&str> {
    let entries = entries.as_array().unwrap().iter();
    entries.map(|e| e["id"].as_str().unwrap()).collect()
}
/// The page can load again before it has the answer, and then only knows the key from before.
#[tokio::test]
async fn a_session_comes_back_also_if_the_first_answer_got_lost() {
    let server = Server::start(&FILES).await;
    let one = server.client("human").await;
    let a = one.open("a.tsx").await;
    one.save(&a, "gap=1").await;
    let (id, key) = (one.session.clone(), one.key.clone());
    drop(one);
    let server = server.restart().await;
    let first = back(&server, &key).await;
    let second = back(&server, &key).await;
    assert_eq!(first.session, id);
    assert_eq!(second.session, id);
    assert_eq!(second.key, key);
    step(&second, "history.undo", "a.tsx").await;
    assert_eq!(server.text("a.tsx"), "gap=0");
}

async fn step(client: &Client, op: &str, path: &str) -> Value {
    let document = client.open(path).await;
    let token = client.acquire(&document.id).await;
    let leases = json!([{ "document": document.id, "token": token }]);
    client.ok(op, json!({ "leases": leases })).await
}

#[tokio::test]
async fn a_session_undoes_and_redoes_after_a_restart() {
    let server = Server::start(&FILES).await;
    let one = server.client("human").await;
    let two = server.client("human").await;
    let a = one.open("a.tsx").await;
    one.save(&a, "gap=1").await;
    let a = one.read(&a.id).await;
    one.save(&a, "gap=2").await;
    let b = two.open("b.tsx").await;
    two.save(&b, "gap=9").await;
    step(&one, "history.undo", "a.tsx").await;
    let before = history(&one).await;
    let (id, key) = (one.session.clone(), one.key.clone());
    drop((one, two));

    let server = server.restart().await;
    let log = server.text(".nox-studio/history.jsonl");
    assert!(!log.contains(&key), "the key itself is not written down");
    // Somebody else gets another ID, and nothing to undo.
    let other = server.client("human").await;
    assert!(history(&other).await["undo"][&other.session].is_null());
    let one = back(&server, &key).await;
    assert_eq!(one.session, id);
    let mut now = history(&one).await;
    // The tasks of the last run are gone.
    for entry in now["entries"].as_array_mut().unwrap() {
        assert!(entry["task"].is_null());
    }
    assert_eq!(now["entries"], before["entries"]);
    assert_eq!(now["undo"], before["undo"]);
    assert_eq!(now["redo"], before["redo"]);
    step(&one, "history.redo", "a.tsx").await;
    assert_eq!(server.text("a.tsx"), "gap=2");
    step(&one, "history.undo", "a.tsx").await;
    step(&one, "history.undo", "a.tsx").await;
    assert_eq!(server.text("a.tsx"), "gap=0");
    // A new entry has a name of its own.
    let a = one.open("a.tsx").await;
    let saved = one.save(&a, "gap=5").await;
    assert_eq!(saved["entry"], "h-4");

    // The key stays good for the next time, and another one does not help.
    drop((one, other));
    let server = server.restart().await;
    assert_ne!(back(&server, "a guess").await.session, id);
    assert_eq!(back(&server, &key).await.session, id);
}

#[tokio::test]
async fn steps_of_files_that_changed_while_the_server_was_away_are_dropped_and_named() {
    let server = Server::start(&FILES).await;
    let one = server.client("human").await;
    for path in ["a.tsx", "b.tsx"] {
        let document = one.open(path).await;
        one.save(&document, "gap=1").await;
    }
    let key = one.key.clone();
    drop(one);
    let dir = server.dir.clone();
    server.stop().await;
    write(&dir.path().join("a.tsx"), "from the IDE");
    let server = Server::with(
        dir,
        std::sync::Arc::new(nox_studio_server::disk::RealDisk),
        |_| {},
    )
    .await;
    let one = back(&server, &key).await;
    let now = history(&one).await;
    assert_eq!(ids(&now["entries"]), ["h-2"]);
    assert_eq!(ids(&now["lost"]), ["h-1"]);
    assert_eq!(now["lost"][0]["owner"], one.session);
    assert_eq!(now["lost"][0]["documents"][0]["path"], "a.tsx");
    step(&one, "history.undo", "b.tsx").await;
    assert_eq!(server.text("b.tsx"), "gap=0");
    assert_eq!(server.text("a.tsx"), "from the IDE");

    // The files that have entries are open again, so another save outside is noticed as well.
    write(&server.path("b.tsx"), "from the IDE");
    server.studio.refresh();
    assert_eq!(ids(&history(&one).await["lost"]), ["h-1", "h-2"]);
    drop(one);
    let server = server.restart().await;
    let now = history(&server.client("human").await).await;
    assert_eq!(ids(&now["entries"]), [""; 0]);
    assert_eq!(ids(&now["lost"]), ["h-1", "h-2"]);
}

#[tokio::test]
async fn a_history_that_was_cut_off_is_used_as_far_as_it_fits() {
    for cut in [1, 40, 400] {
        let server = Server::start(&FILES).await;
        let one = server.client("human").await;
        for path in ["a.tsx", "b.tsx"] {
            let document = one.open(path).await;
            one.save(&document, "gap=1").await;
        }
        drop(one);
        let log = server.path(".nox-studio/history.jsonl");
        let dir = server.dir.clone();
        server.stop().await;
        let size = log.metadata().unwrap().len();
        let mut file = OpenOptions::new().write(true).open(&log).unwrap();
        file.set_len(size - cut).unwrap();
        file.flush().unwrap();
        let disk = std::sync::Arc::new(nox_studio_server::disk::RealDisk);
        let server = Server::with(dir, disk, |_| {}).await;
        let one = server.client("human").await;
        let now = history(&one).await;
        // The second file may have changed after what is left of the history.
        assert!(ids(&now["entries"]).contains(&"h-1"), "{cut}: {now}");
        assert_eq!(
            ids(&now["entries"]).contains(&"h-2"),
            cut == 1,
            "{cut}: {now}"
        );
        // And it is written on in a file that can be read.
        let a = one.open("a.tsx").await;
        one.save(&a, "gap=7").await;
        drop(one);
        let server = server.restart().await;
        let now = history(&server.client("human").await).await;
        assert_eq!(
            now["entries"].as_array().unwrap().last().unwrap()["documents"][0]["path"],
            "a.tsx"
        );
    }
}

const VIEW: [&str; 3] = ["a.tsx", "b.tsx", "c.tsx"];

/// A step over files that a session sees as one history, for the first of them.
async fn step_in_view(client: &Client, op: &str) -> Value {
    let mut leases = Vec::new();
    let mut first = Value::Null;
    for path in VIEW {
        let document = client.open(path).await;
        let token = client.acquire(&document.id).await;
        leases.push(json!({ "document": document.id, "token": token }));
        if first.is_null() {
            first = json!(document.id);
        }
    }
    let params = json!({ "document": first, "leases": leases });
    let reply = client.call(op, params).await;
    client
        .ok("lease.release", json!({ "leases": leases }))
        .await;
    reply
}

async fn let_go(client: &Client, document: &str) {
    let token = client.acquire(document).await;
    let leases = json!([{ "document": document, "token": token }]);
    client
        .ok("lease.release", json!({ "leases": leases }))
        .await;
}

async fn follow_view(client: &Client) {
    let mut documents = Vec::new();
    for path in VIEW {
        documents.push(client.open(path).await.id);
    }
    let params = json!({ "document": documents[0], "documents": documents[1..] });
    client.ok("history.follow", params).await;
}

/// What a person expects of undo and redo: every edit of any of the files is one step of one line,
/// and an edit ends what could be redone. Restarts in between change nothing.
#[tokio::test]
async fn edits_of_files_that_are_seen_together_are_one_history() {
    for seed in 1..=6_u64 {
        let files = VIEW.map(|path| (path, "gap=0"));
        let mut server = Server::start(&files).await;
        let mut one = server.client("human").await;
        follow_view(&one).await;
        let mut key = one.key.clone();
        // The versions of all files, of which `at` is the present one.
        let mut line = vec![["gap=0".to_owned(), "gap=0".to_owned(), "gap=0".to_owned()]];
        let mut at = 0;
        let mut random = seed * 7919;
        let mut next = |below: u64| {
            random = random
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (random >> 33) % below
        };
        for turn in 1..=40 {
            match next(10) {
                0..=3 => {
                    let mut now = line[at].clone();
                    let file = usize::try_from(next(3)).unwrap();
                    now[file] = format!("gap={turn}");
                    let document = one.open(VIEW[file]).await;
                    one.save(&document, &now[file]).await;
                    let_go(&one, &document.id).await;
                    line.truncate(at + 1);
                    line.push(now);
                    at += 1;
                }
                4..=6 => {
                    let reply = step_in_view(&one, "history.undo").await;
                    assert_eq!(reply["ok"], at > 0, "seed {seed}, turn {turn}: {reply}");
                    at = at.saturating_sub(1);
                }
                7..=8 => {
                    let reply = step_in_view(&one, "history.redo").await;
                    let is_there = at + 1 < line.len();
                    assert_eq!(reply["ok"], is_there, "seed {seed}, turn {turn}: {reply}");
                    at += usize::from(is_there);
                }
                _ => {
                    drop(one);
                    server = server.restart().await;
                    one = back(&server, &key).await;
                    // Without any steps it is somebody new.
                    if one.key != key {
                        follow_view(&one).await;
                        key = one.key.clone();
                    }
                }
            }
            let now = VIEW.map(|path| server.text(path));
            assert_eq!(now, line[at], "seed {seed}, turn {turn}");
        }
    }
}

#[tokio::test]
async fn an_edit_of_one_file_ends_what_could_be_redone_in_the_others() {
    let server = Server::start(&VIEW.map(|path| (path, "gap=0"))).await;
    let (one, two) = (server.client("human").await, server.client("human").await);
    follow_view(&one).await;
    follow_view(&two).await;
    let save = async |client: &Client, path: &str, text: &str| {
        let document = client.open(path).await;
        client.save(&document, text).await;
        let_go(client, &document.id).await;
    };
    save(&one, "a.tsx", "gap=1").await;
    step_in_view(&one, "history.undo").await;
    save(&two, "c.tsx", "gap=3").await;
    step_in_view(&two, "history.undo").await;
    save(&one, "b.tsx", "gap=2").await;
    // The other window keeps its own steps.
    let redo = history(&one).await["redo"].clone();
    assert_eq!(redo, json!({ &two.session: "h-2" }));
    step_in_view(&one, "history.undo").await;
    step_in_view(&two, "history.redo").await;
    let again = step_in_view(&one, "history.redo").await;
    assert_eq!(again["result"]["entry"]["id"], "h-3");
    assert_eq!(VIEW.map(|p| server.text(p)), ["gap=0", "gap=2", "gap=3"]);
    let more = step_in_view(&one, "history.redo").await;
    assert_eq!(more["error"]["code"], "history_empty");
}
