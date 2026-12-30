use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use nox_studio_server::disk::RealDisk;
use nox_studio_server::studio::{Settings, Studio};
use nox_studio_server::tsx::TsxEngine;
use serde_json::{Value, json};

use crate::support::*;

const FILES: [(&str, &str); 3] = [("a.tsx", "a0"), ("b.tsx", "b0"), ("c.tsx", "c0")];

async fn leases(client: &Client, documents: &[&Document]) -> Value {
    let mut leases = Vec::new();
    for document in documents {
        leases
            .push(json!({ "document": document.id, "token": client.acquire(&document.id).await }));
    }
    json!({ "leases": leases })
}

/// One finished task that replaces the whole text of each file.
async fn change(client: &Client, changes: &[(&Document, &str)]) -> Value {
    let mut current = Vec::new();
    for (document, _) in changes {
        current.push(client.read(&document.id).await);
    }
    let task = begin(client, client, &current.iter().collect::<Vec<_>>()).await;
    let edits: Vec<_> = current
        .iter()
        .zip(changes)
        .map(|(document, (_, to))| set(document, &document.source, to))
        .collect();
    client.batch(&task, json!(edits)).await;
    client.commit(&task).await
}

async fn history(client: &Client) -> Value {
    client.ok("state.read", json!({})).await["history"].clone()
}

fn hidden(directory: &Path) -> Vec<String> {
    let names = fs::read_dir(directory).unwrap();
    names
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n.starts_with(".nox-") && n != ".nox-studio")
        .collect()
}

#[tokio::test]
async fn one_drag_is_one_undo_step() {
    let server = Server::start(&[("card.tsx", "width=100 /* 한글 */\r\n")]).await;
    let human = server.client("human").await;
    let card = human.open("card.tsx").await;
    let mut events = human.subscribe().await;
    let task = begin(&human, &human, &[&card]).await;
    let mut draft = card.clone();
    for (from, to) in [("100", "110"), ("110", "120"), ("120", "130")] {
        draft = human
            .batch(&task, json!([set(&draft, from, to)]))
            .await
            .remove(0);
    }
    let done = human.commit(&task).await;
    let changed = "width=130 /* 한글 */\r\n";
    assert_eq!(server.text("card.tsx"), changed);
    let entry = &done["entry"];
    assert_eq!(
        events.wait("history.changed").await["history"]["undo"][&human.session],
        *entry
    );

    let held = leases(&human, &[&card]).await;
    let undone = human.ok("history.undo", held.clone()).await;
    assert_eq!(undone["entry"]["id"], *entry);
    assert_eq!(undone["documents"][0]["revision"], card.revision);
    assert_eq!(server.text("card.tsx"), card.source);
    assert_eq!(
        human.err("history.undo", held.clone()).await,
        "history_empty"
    );
    human.ok("history.redo", held.clone()).await;
    assert_eq!(server.text("card.tsx"), changed);
    assert_eq!(human.err("history.redo", held).await, "history_empty");

    let kept = human.ok("history.read", json!({ "entry": entry })).await;
    assert_eq!(kept["entry"]["commands"].as_array().unwrap().len(), 3);
    assert_eq!(kept["entry"]["files"][0]["before"], card.source);
}

#[tokio::test]
async fn an_ai_task_over_several_files_is_one_undo_step() {
    let server = Server::start(&FILES).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (a, b, c) = (
        human.open("a.tsx").await,
        human.open("b.tsx").await,
        human.open("c.tsx").await,
    );
    let task = begin(&human, &ai, &[&a, &b, &c]).await;
    let first = ai
        .batch(&task, json!([set(&a, "a0", "a1"), set(&b, "b0", "b1")]))
        .await;
    let a1 = first.iter().find(|d| d.id == a.id).unwrap();
    ai.batch(&task, json!([set(a1, "a1", "a2")])).await;
    ai.commit(&task).await;
    let texts = || {
        [
            server.text("a.tsx"),
            server.text("b.tsx"),
            server.text("c.tsx"),
        ]
    };
    assert_eq!(texts(), ["a2", "b1", "c0"]);
    let entry = history(&human).await["entries"][0].clone();
    assert_eq!(entry["summary"], "test task");
    assert_eq!(entry["actor"], ai.session);
    // The file that did not change is not part of the entry.
    assert_eq!(entry["documents"].as_array().unwrap().len(), 2);

    // The approver undoes it, not some other window.
    assert_eq!(entry["owner"], human.session);
    let held = leases(&human, &[&a, &b]).await;
    assert_eq!(ai.err("history.undo", held.clone()).await, "forbidden");
    for _ in 0..3 {
        human.ok("history.undo", held.clone()).await;
        assert_eq!(texts(), ["a0", "b0", "c0"]);
        human.ok("history.redo", held.clone()).await;
        assert_eq!(texts(), ["a2", "b1", "c0"]);
    }
}

#[tokio::test]
async fn only_saved_changes_are_recorded() {
    let server = Server::start(&FILES).await;
    let human = server.client("human").await;
    let a = human.open("a.tsx").await;
    let task = begin(&human, &human, &[&a]).await;
    human.batch(&task, json!([set(&a, "a0", "a1")])).await;
    human.ok("task.rollback", json!({ "task": task })).await;
    // Neither is a task that ends where it began.
    let task = begin(&human, &human, &[&a]).await;
    let draft = human.batch(&task, json!([set(&a, "a0", "a1")])).await;
    human
        .batch(&task, json!([set(&draft[0], "a1", "a0")]))
        .await;
    let done = human.commit(&task).await;
    assert_eq!(done["entry"], Value::Null);
    assert_eq!(history(&human).await["entries"], json!([]));
    // A direct save is.
    human.save(&a, "a1").await;
    human.ok("history.undo", leases(&human, &[&a]).await).await;
    assert_eq!(server.text("a.tsx"), "a0");
}

#[tokio::test]
async fn undo_needs_every_lease_and_no_open_task() {
    let server = Server::start(&FILES).await;
    let (human, other) = (server.client("human").await, server.client("human").await);
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    change(&human, &[(&a, "a1"), (&b, "b1")]).await;
    let stale = leases(&human, &[&a, &b]).await;

    let reply = human
        .call("history.undo", leases(&human, &[&a]).await)
        .await;
    assert_eq!(reply["error"]["code"], "lease_required");
    let needed = reply["error"]["details"]["documents"].as_array().unwrap();
    assert_eq!(needed.len(), 2);
    assert_eq!(
        other.err("history.undo", stale.clone()).await,
        "history_empty"
    );
    let mut named = stale.clone();
    named["entry"] = history(&human).await["entries"][0]["id"].clone();
    assert_eq!(other.err("history.undo", named).await, "lease_held");
    human.ok("lease.release", stale.clone()).await;
    let held = leases(&human, &[&a, &b]).await;
    assert_eq!(human.err("history.undo", stale).await, "lease_stale");

    let current = human.read(&a.id).await;
    let task = begin(&human, &human, &[&current]).await;
    assert_eq!(
        human.err("history.undo", held.clone()).await,
        "document_busy"
    );
    human.ok("task.rollback", json!({ "task": task })).await;
    assert_eq!(server.text("a.tsx"), "a1");
    human.ok("history.undo", held).await;
    assert_eq!(server.text("b.tsx"), "b0");
}

#[tokio::test]
async fn history_never_overwrites_an_external_save() {
    let server = Server::start(&FILES).await;
    let human = server.client("human").await;
    let (a, b, c) = (
        human.open("a.tsx").await,
        human.open("b.tsx").await,
        human.open("c.tsx").await,
    );
    change(&human, &[(&c, "c1")]).await;
    change(&human, &[(&a, "a1"), (&b, "b1")]).await;
    change(&human, &[(&b, "b2")]).await;
    let held = leases(&human, &[&b]).await;
    human.ok("history.undo", held).await;
    write(&server.path("a.tsx"), "from the IDE");

    // Undoing the entry of a and b would lose the external save.
    let params = leases(&human, &[&a, &b]).await;
    let code = human.err("history.undo", params).await;
    assert!(
        ["lease_required", "revision_conflict"].contains(&code.as_str()),
        "{code}"
    );
    assert_eq!(server.text("a.tsx"), "from the IDE");
    assert_eq!(server.text("b.tsx"), "b1");
    // What does not involve the file is still there, in both directions.
    let left = history(&human).await;
    assert_eq!(left["entries"].as_array().unwrap().len(), 2);
    human.ok("history.redo", leases(&human, &[&b]).await).await;
    assert_eq!(server.text("b.tsx"), "b2");
    let mut params = leases(&human, &[&c]).await;
    params["document"] = json!(c.id);
    human.ok("history.undo", params).await;
    assert_eq!(server.text("c.tsx"), "c0");
}

#[tokio::test]
async fn a_new_change_ends_the_redo_branch_of_its_files() {
    let server = Server::start(&FILES).await;
    let human = server.client("human").await;
    let (a, b, c) = (
        human.open("a.tsx").await,
        human.open("b.tsx").await,
        human.open("c.tsx").await,
    );
    change(&human, &[(&c, "c1")]).await;
    change(&human, &[(&a, "a1"), (&b, "b1")]).await;
    change(&human, &[(&b, "b2")]).await;
    let held = leases(&human, &[&a, &b, &c]).await;
    for _ in 0..3 {
        human.ok("history.undo", held.clone()).await;
    }
    assert_eq!(history(&human).await["undo"], json!({}));
    change(&human, &[(&a, "x")]).await;
    // The entry of a and b is gone, and so is the one that built on its b. c is unrelated.
    let left = history(&human).await;
    assert_eq!(left["entries"].as_array().unwrap().len(), 2);
    human.ok("history.redo", held.clone()).await;
    assert_eq!(server.text("c.tsx"), "c1");
    assert_eq!(human.err("history.redo", held).await, "history_empty");
    assert_eq!(server.text("b.tsx"), "b0");
}

#[tokio::test]
async fn an_entry_waits_for_later_changes_of_its_files() {
    let server = Server::start(&FILES).await;
    let human = server.client("human").await;
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    let first = change(&human, &[(&a, "a1"), (&b, "b1")]).await["entry"].clone();
    let second = change(&human, &[(&b, "b2")]).await["entry"].clone();
    // The content of b is as the first entry left it, but the order still matters.
    let third = change(&human, &[(&b, "b1")]).await["entry"].clone();
    let mut params = leases(&human, &[&a, &b]).await;
    params["document"] = json!(a.id);
    let reply = human.call("history.undo", params.clone()).await;
    assert_eq!(reply["error"]["code"], "history_blocked");
    assert_eq!(reply["error"]["details"]["entry"], first);
    assert_eq!(reply["error"]["details"]["blockedBy"], third);
    params["document"] = Value::Null;
    for entry in [&third, &second, &first] {
        params["entry"] = entry.clone();
        human.ok("history.undo", params.clone()).await;
    }
    params["entry"] = second;
    assert_eq!(human.err("history.redo", params).await, "history_blocked");
    assert_eq!(server.text("b.tsx"), "b0");
}

#[tokio::test]
async fn history_has_a_limit() {
    let server = Server::with(workspace(&FILES), Arc::new(RealDisk), |settings| {
        settings.history_entries = 3;
        settings.history_bytes = 1000;
    })
    .await;
    let human = server.client("human").await;
    let a = human.open("a.tsx").await;
    for i in 1..=5 {
        change(&human, &[(&a, &format!("a{i}"))]).await;
    }
    let held = leases(&human, &[&a]).await;
    for _ in 0..3 {
        human.ok("history.undo", held.clone()).await;
    }
    assert_eq!(
        human.err("history.undo", held.clone()).await,
        "history_empty"
    );
    assert_eq!(server.text("a.tsx"), "a2");
    // The newest entry is kept whatever its size.
    change(&human, &[(&a, &"x".repeat(2000))]).await;
    assert_eq!(
        history(&human).await["entries"].as_array().unwrap().len(),
        1
    );
    human.ok("history.undo", held).await;
    assert_eq!(server.text("a.tsx"), "a2");
}

const SCREEN: &str = r#"import { Box, Button, Stack, Text } from "@lesomnus/nox";
export default function Screen() {
  return (
    <Stack gap={8}>
      <Box padding={4}>
        <Text>one</Text>
      </Box>
      <Button size="small">two</Button>
    </Stack>
  );
}
"#;

/// Saves the document with one piece of text replaced, and gives the file back.
async fn replace(client: &Client, document: &Document, from: &str, to: &str) -> Value {
    let now = client.read(&document.id).await;
    assert_eq!(now.source.matches(from).count(), 1, "{from}");
    let done = client.save(&now, &now.source.replace(from, to)).await;
    release(client, document).await;
    done["entry"].clone()
}

async fn release(client: &Client, document: &Document) {
    let held = leases(client, &[document]).await;
    client.ok("lease.release", held).await;
}

/// Undoes or redoes, and gives the file back.
async fn step(client: &Client, op: &str, document: &Document, extra: Value) -> Value {
    let mut params = leases(client, &[document]).await;
    for (name, value) in extra.as_object().unwrap() {
        params[name] = value.clone();
    }
    let reply = client.call(op, params).await;
    release(client, document).await;
    reply
}

#[tokio::test]
async fn a_session_undoes_only_its_own_entries() {
    let server = Server::tsx(&[("s.tsx", SCREEN)]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let s = x.open("s.tsx").await;
    let gap = replace(&x, &s, "gap={8}", "gap={16}").await;
    let size = replace(&y, &s, "small", "large").await;
    let next = history(&x).await["undo"].clone();
    assert_eq!(next, json!({ &x.session: gap, &y.session: size }));

    let text = || server.text("s.tsx");
    let undone = step(&x, "history.undo", &s, json!({})).await;
    assert_eq!(undone["result"]["entry"]["id"], gap, "{undone}");
    assert_eq!(text(), SCREEN.replace("small", "large"));
    let again = step(&x, "history.undo", &s, json!({})).await;
    assert_eq!(again["error"]["code"], "history_empty");

    // The change of the other one goes away under what can be redone.
    step(&y, "history.undo", &s, json!({})).await;
    assert_eq!(text(), SCREEN);
    step(&x, "history.redo", &s, json!({})).await;
    assert_eq!(text(), SCREEN.replace("gap={8}", "gap={16}"));
    // A new change of the other one does not end the redo branch of this one.
    step(&x, "history.undo", &s, json!({})).await;
    replace(&y, &s, "padding={4}", "padding={2}").await;
    let redone = step(&x, "history.redo", &s, json!({})).await;
    assert_eq!(redone["ok"], true, "{redone}");
    assert!(text().contains("gap={16}") && text().contains("padding={2}"));
}

#[tokio::test]
async fn undo_asks_before_it_touches_a_layer_that_somebody_else_changed() {
    let server = Server::tsx(&[("s.tsx", SCREEN)]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let s = x.open("s.tsx").await;
    replace(&x, &s, "padding={4}", "padding={4} width=\"fill\"").await;
    replace(&y, &s, "padding={4}", "padding={2}").await;
    let after = server.text("s.tsx");
    let refused = step(&x, "history.undo", &s, json!({})).await;
    assert_eq!(refused["error"]["code"], "history_conflict");
    assert_eq!(refused["error"]["details"]["force"], true, "{refused}");
    assert_eq!(refused["error"]["details"]["others"], json!(["test 2"]));
    assert_eq!(server.text("s.tsx"), after);
    let forced = step(&x, "history.undo", &s, json!({ "force": true })).await;
    assert_eq!(forced["ok"], true, "{forced}");
    assert_eq!(
        server.text("s.tsx"),
        SCREEN.replace("padding={4}", "padding={2}")
    );
}

#[tokio::test]
async fn undo_never_loses_the_work_of_somebody_else() {
    let server = Server::tsx(&[("s.tsx", SCREEN)]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let s = x.open("s.tsx").await;
    // The same value, and work inside of what would go away.
    let import = "Text } from";
    for (from, to, theirs, instead) in [
        ("gap={8}", "gap={16}", "gap={16}", "gap={24}"),
        (
            "</Button>\n",
            "</Button>\n      <Stack><Text>new</Text></Stack>\n",
            "new",
            "newer",
        ),
        // The import is needed by what the other one added.
        (
            import,
            "Text, Grid } from",
            "</Box>\n",
            "</Box>\n      <Grid />\n",
        ),
    ] {
        replace(&x, &s, from, to).await;
        replace(&y, &s, theirs, instead).await;
        let after = server.text("s.tsx");
        for force in [false, true] {
            let refused = step(&x, "history.undo", &s, json!({ "force": force })).await;
            assert_eq!(refused["error"]["code"], "history_conflict", "{refused}");
            assert_eq!(refused["error"]["details"]["force"], false, "{refused}");
        }
        assert_eq!(server.text("s.tsx"), after);
        // Their own undo is fine, and then so is this one.
        for client in [&y, &x] {
            let undone = step(client, "history.undo", &s, json!({})).await;
            assert_eq!(undone["ok"], true, "{undone}");
        }
        assert_eq!(server.text("s.tsx"), SCREEN);
    }
}

/// Documents in the order the server writes them.
async fn ordered(human: &Client) -> Vec<(Document, &'static str)> {
    let mut documents = Vec::new();
    for (path, _) in FILES {
        documents.push((human.open(path).await, path));
    }
    documents.sort_by(|x, y| x.0.id.cmp(&y.0.id));
    documents
}

#[tokio::test]
async fn a_failure_at_the_second_file_restores_the_first() {
    for failing in 1..=3 {
        let disk = BrokenDisk::failing(failing, false);
        let server = Server::with(workspace(&FILES), disk, |_| {}).await;
        let human = server.client("human").await;
        let mut events = human.subscribe().await;
        let documents = ordered(&human).await;
        let all: Vec<_> = documents.iter().map(|(d, _)| d).collect();
        let task = begin(&human, &human, &all).await;
        let edits: Vec<_> = all.iter().map(|d| set(d, "0", "1")).collect();
        human.batch(&task, json!(edits)).await;
        human.preview(&task).await;
        let commit = json!({ "task": task, "step": 1 });
        assert_eq!(human.err("task.commit", commit.clone()).await, "io_error");
        for (document, path) in &documents {
            assert_eq!(server.text(path), document.source);
        }
        assert!(hidden(server.dir.path()).is_empty());
        assert_eq!(history(&human).await["entries"], json!([]));

        // The same task can still be committed, and is announced only then.
        human.ok("task.commit", commit).await;
        for (path, _) in FILES {
            assert!(server.text(path).ends_with('1'));
        }
        let changed = events.wait("document.changed").await;
        assert_eq!(changed["origin"]["kind"], "commit");
        assert!(!server.path(".nox-studio/journal.json").exists());
    }
}

/// Commits a change of three files and cuts the power while the second one is replaced.
async fn interrupted() -> (Server, Vec<(Document, &'static str)>) {
    let disk = BrokenDisk::failing(2, true);
    let server = Server::with(workspace(&FILES), disk, |_| {}).await;
    let human = server.client("human").await;
    let documents = ordered(&human).await;
    let all: Vec<_> = documents.iter().map(|(d, _)| d).collect();
    let task = begin(&human, &human, &all).await;
    let edits: Vec<_> = all.iter().map(|d| set(d, "0", "1")).collect();
    human.batch(&task, json!(edits)).await;
    human.preview(&task).await;
    let commit = json!({ "task": task, "step": 1 });
    assert_eq!(human.err("task.commit", commit).await, "io_error");
    // The workspace is really half written, and the server does not serve that state.
    assert!(server.text(documents[0].1).ends_with('1'));
    assert!(server.text(documents[1].1).ends_with('0'));
    let read = json!({ "document": documents[0].0.id });
    assert_eq!(human.err("document.read", read).await, "recovery_pending");
    (server, documents)
}

#[tokio::test]
async fn a_restart_undoes_a_half_finished_commit() {
    let (server, documents) = interrupted().await;
    assert_eq!(hidden(server.dir.path()).len(), 2);
    let server = server.restart().await;
    for (path, source) in FILES {
        assert_eq!(server.text(path), source);
    }
    assert!(hidden(server.dir.path()).is_empty());
    let human = server.client("human").await;
    let state = human.ok("state.read", json!({})).await;
    let result = |i: usize| {
        let files = state["recovery"].as_array().unwrap();
        let file = files.iter().find(|f| f["path"] == documents[i].1).unwrap();
        file["result"].clone()
    };
    assert_eq!(result(0), "restored");
    assert_eq!(result(1), "unchanged");
    // Document IDs survive, and work goes on.
    let again = human.open(documents[0].1).await;
    assert_eq!(again.id, documents[0].0.id);
    human.save(&again, "after").await;
    drop(human);
    let server = server.restart().await;
    assert_eq!(server.text(documents[0].1), "after");
}

#[tokio::test]
async fn recovery_keeps_what_was_saved_after_the_crash() {
    let (server, documents) = interrupted().await;
    let dir = server.dir.clone();
    server.stop().await;
    write(&dir.path().join(documents[1].1), "from the IDE");
    fs::remove_file(dir.path().join(documents[2].1)).unwrap();
    let server = Server::with(dir, Arc::new(RealDisk), |_| {}).await;
    assert_eq!(server.text(documents[0].1), documents[0].0.source);
    assert_eq!(server.text(documents[1].1), "from the IDE");
    assert!(!server.path(documents[2].1).exists());

    let (server, documents) = interrupted().await;
    let dir = server.dir.clone();
    server.stop().await;
    write(&dir.path().join(documents[0].1), "from the IDE");
    let server = Server::with(dir, Arc::new(RealDisk), |_| {}).await;
    assert_eq!(server.text(documents[0].1), "from the IDE");
    assert_eq!(server.text(documents[1].1), documents[1].0.source);
}

#[tokio::test]
async fn a_finished_commit_is_not_undone_because_its_journal_was_left() {
    // Interrupted after the last file: no prepared file is left.
    let (server, documents) = interrupted().await;
    let dir = server.dir.clone();
    server.stop().await;
    for name in hidden(dir.path()) {
        fs::remove_file(dir.path().join(name)).unwrap();
    }
    write(&dir.path().join(documents[1].1), "edited later");
    let server = Server::with(dir, Arc::new(RealDisk), |_| {}).await;
    assert!(server.text(documents[0].1).ends_with('1'));
    assert_eq!(server.text(documents[1].1), "edited later");
    assert!(!server.path(".nox-studio/journal.json").exists());
}

#[tokio::test]
async fn one_server_per_workspace() {
    let server = Server::start(&FILES).await;
    let second = Studio::new(
        Settings::new(server.dir.path()),
        Arc::new(TsxEngine::default()),
        Arc::new(RealDisk),
        server.clock.clone(),
    );
    let error = second.err().unwrap();
    assert_eq!(error.kind(), std::io::ErrorKind::ResourceBusy);
    let ignore = server.text(".nox-studio/.gitignore");
    assert_eq!(ignore, "*\n");
}

#[tokio::test]
async fn a_new_server_waits_for_the_one_that_ends() {
    let first = Server::start(&FILES).await;
    let dir = first.dir.clone();
    let mut settings = Settings::new(dir.path());
    settings.patience = Duration::from_secs(10);
    let second = tokio::task::spawn_blocking(move || {
        let engine = Arc::new(TsxEngine::default());
        Studio::new(
            settings,
            engine,
            Arc::new(RealDisk),
            Arc::<FakeClock>::default(),
        )
        .map(drop)
    });
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(!second.is_finished());
    first.stop().await;
    second.await.unwrap().unwrap();
}
