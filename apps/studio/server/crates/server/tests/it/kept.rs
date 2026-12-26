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
