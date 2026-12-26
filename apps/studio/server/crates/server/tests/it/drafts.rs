//! Drafts that wait for a person, while something else saves the file or the server restarts.

use std::fs;

use serde_json::{Value, json};

use crate::support::{Client, Document, Server, begin, workspace, write};

const PAIR: &str = r#"import { Stack, Text } from "@lesomnus/nox";

export default function Pair() {
  return (
    <Stack gap={8}>
      <Text>one</Text>
      <Text>two</Text>
    </Stack>
  );
}
"#;

fn edit(document: &Document, command: Value) -> Value {
    let mut edit = json!({ "document": document.id, "revision": document.revision });
    for (name, value) in command.as_object().unwrap() {
        edit[name] = value.clone();
    }
    edit
}

fn set(id: &str, name: &str, value: Value) -> Value {
    json!({ "type": "set", "id": id, "name": name, "value": value })
}

async fn amend(human: &Client, task: &str, on: &Document, command: Value) {
    let params = json!({ "task": task, "summary": "by hand", "edits": [edit(on, command)] });
    human.ok("task.amend", params).await;
}

/// The agent sets the gap to 20, and the person then the second text to "mine".
async fn draft(human: &Client, ai: &Client) -> (Document, String) {
    let pair = human.open("pair.tsx").await;
    let lease = json!({ "document": pair.id, "token": human.acquire(&pair.id).await });
    let begun = human
        .ok(
            "task.begin",
            json!({
                "summary": "More room",
                "actor": ai.session,
                "targets": [{ "document": pair.id }],
                "operations": ["set"],
                "review": true,
                "leases": [lease],
            }),
        )
        .await;
    let task = begun["task"]["id"].as_str().unwrap().to_owned();
    let made = ai
        .batch(&task, json!([edit(&pair, set("n0", "gap", json!(20)))]))
        .await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;
    amend(human, &task, &made[0], set("n2", "content", json!("mine"))).await;
    (pair, task)
}

async fn commit(human: &Client, task: &str) {
    let step = human.task(task).await["step"].clone();
    human
        .ok("task.commit", json!({ "task": task, "step": step }))
        .await;
}

fn drafted() -> String {
    PAIR.replace("{8}", "{20}").replace("two", "mine")
}

#[tokio::test]
async fn a_finished_draft_moves_on_to_what_something_else_saved() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    let later = |text: &str| text.replace("one", "first") + "// formatted\n";
    write(&server.path("pair.tsx"), &later(PAIR));
    server.studio.refresh();

    let seen = human.task(&task).await;
    assert_eq!(seen["state"], "submitted");
    assert_eq!(seen["rebased"], 1);
    assert_eq!(seen["drafts"][0]["source"], later(&drafted()));
    // Nobody saved anything of it yet.
    assert_eq!(server.text("pair.tsx"), later(PAIR));
    // Every step by hand can still be taken back and done again.
    let params = json!({ "task": task });
    human.ok("task.amend.undo", params.clone()).await;
    let seen = human.task(&task).await;
    assert_eq!(
        seen["drafts"][0]["source"],
        later(&PAIR.replace("{8}", "{20}"))
    );
    human.ok("task.amend.redo", params).await;
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), later(&drafted()));
    assert_eq!(human.owner(&pair).await, Some(human.session.clone()));
}

#[tokio::test]
async fn what_the_person_saw_is_not_what_is_saved_after_the_file_changed() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    let step = human.task(&task).await["step"].clone();
    write(&server.path("pair.tsx"), &PAIR.replace("one", "first"));
    let params = json!({ "task": task, "step": step });
    human.err("task.commit", params).await;
    assert_eq!(server.text("pair.tsx"), PAIR.replace("one", "first"));
    assert_eq!(human.task(&task).await["state"], "submitted");
}

#[tokio::test]
async fn a_draft_that_does_not_fit_is_kept_and_partly_restored() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    // The same property as the agent.
    let now = PAIR.replace("{8}", "{4}");
    write(&server.path("pair.tsx"), &now);
    server.studio.refresh();

    let seen = human.task(&task).await;
    assert_eq!(seen["state"], "cancelled");
    assert_eq!(seen["reason"], "external_change");
    assert_eq!(seen["lost"][0]["path"], "pair.tsx");
    let params = json!({ "task": task });
    let read = human.ok("task.read", params.clone()).await;
    assert_eq!(read["files"][0]["baseSource"], PAIR);
    assert_eq!(read["files"][0]["source"], drafted());

    let other = server.client("human").await;
    assert_eq!(other.err("task.restore", params.clone()).await, "forbidden");
    assert_eq!(ai.err("task.restore", params.clone()).await, "forbidden");
    let restored = human.ok("task.restore", params.clone()).await;
    assert_eq!(
        (&restored["applied"], &restored["left"]),
        (&json!(1), &json!(1))
    );
    let seen = human.task(&task).await;
    assert_eq!(seen["state"], "submitted");
    assert_eq!(seen["lost"], json!([]));
    assert_eq!(seen["drafts"][0]["source"], now.replace("two", "mine"));
    assert_eq!(server.text("pair.tsx"), now);
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), now.replace("two", "mine"));
    assert_eq!(human.owner(&pair).await, Some(human.session.clone()));
}

#[tokio::test]
async fn a_draft_of_which_nothing_fits_stays_readable() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    write(
        &server.path("pair.tsx"),
        "export default function Pair() {\n  return <p>new</p>;\n}\n",
    );
    server.studio.refresh();
    let params = json!({ "task": task });
    assert_eq!(
        human.err("task.restore", params.clone()).await,
        "edit_rejected"
    );
    let read = human.ok("task.read", params.clone()).await;
    assert_eq!(read["files"][0]["source"], drafted());
    human.ok("task.rollback", params.clone()).await;
    assert_eq!(human.task(&task).await["lost"], json!([]));
    assert_eq!(human.err("task.restore", params).await, "task_closed");
}

#[tokio::test]
async fn a_file_that_is_written_in_two_steps_keeps_its_draft() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    write(&server.path("pair.tsx"), "");
    server.studio.refresh();
    assert_eq!(human.task(&task).await["state"], "submitted");
    write(&server.path("pair.tsx"), &(PAIR.to_owned() + "// saved\n"));
    server.studio.refresh();
    let seen = human.task(&task).await;
    assert_eq!(seen["state"], "submitted");
    assert_eq!(seen["drafts"][0]["source"], drafted() + "// saved\n");

    // One that stays empty is empty.
    write(&server.path("pair.tsx"), "");
    server.studio.refresh();
    server.clock.advance(60_000);
    server.studio.refresh();
    assert_eq!(human.task(&task).await["state"], "cancelled");
}

/// Stops the server and starts another one on the same files. Returns the key of the person.
async fn restart(server: Server, human: Client, ai: Client) -> (Server, String) {
    let key = human.key.clone();
    drop((human, ai));
    let dir = server.dir.clone();
    server.stop().await;
    (Server::tsx_in(dir, |_| {}).await, key)
}

async fn resumed(server: &Server, key: &str) -> Client {
    let mut human = server.client("human").await;
    let params = json!({ "kind": "human", "label": "again", "resume": key });
    let opened = human.ok("session.open", params).await;
    human.key = opened["key"].as_str().unwrap().into();
    human.session = opened["session"]["id"].as_str().unwrap().into();
    human
}

#[tokio::test]
async fn a_finished_draft_is_there_after_a_restart() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    let before = human.task(&task).await;
    let (server, key) = restart(server, human, ai).await;

    // A page can be loaded once more before it knows its new key.
    let _ = resumed(&server, &key).await;
    let human = resumed(&server, &key).await;
    let seen = human.task(&task).await;
    assert_eq!(seen["state"], "submitted");
    assert_eq!(seen["approver"], human.session);
    assert_eq!(seen["drafts"][0]["source"], drafted());
    assert_eq!(seen["byHand"], before["byHand"]);
    // Nobody else is taken for the agent of that time.
    let ai = server.client("ai").await;
    assert_ne!(seen["actor"], ai.session);
    human.ok("task.amend.undo", json!({ "task": task })).await;
    let continues = json!({ "task": task, "actor": ai.session });
    human.ok("task.continue", continues).await;
    let now = ai.read(&pair.id).await;
    let read = ai.preview(&task).await;
    let mut draft = ai.read(&pair.id).await;
    draft.revision = read["files"][0]["revision"].as_str().unwrap().into();
    assert_eq!(now.revision, pair.revision);
    ai.batch(&task, json!([edit(&draft, set("n0", "gap", json!(24)))]))
        .await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), PAIR.replace("{8}", "{24}"));
    assert!(!server.path(".nox-studio/drafts.json").exists());

    // The next one has an ID of its own.
    let ai = server.client("ai").await;
    let pair = human.read(&pair.id).await;
    assert_ne!(begin(&human, &ai, &[&pair]).await, task);
}

#[tokio::test]
async fn a_window_gets_its_history_and_its_draft_back() {
    let earlier = PAIR.replace("one", "zero");
    let server = Server::tsx(&[("pair.tsx", &earlier)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let pair = human.open("pair.tsx").await;
    human.save(&pair, PAIR).await;
    let (pair, task) = draft(&human, &ai).await;
    let id = human.session.clone();
    let (server, key) = restart(server, human, ai).await;
    // The answer to the first request can get lost when the page loads again.
    let first = resumed(&server, &key).await;
    assert_eq!(first.session, id);
    let human = resumed(&server, &key).await;
    assert_eq!(human.session, id);
    assert_eq!(human.task(&task).await["approver"], id);
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), drafted());
    for expected in [PAIR, &earlier] {
        let token = human.acquire(&pair.id).await;
        let leases = json!([{ "document": pair.id, "token": token }]);
        human.ok("history.undo", json!({ "leases": leases })).await;
        assert_eq!(server.text("pair.tsx"), expected);
    }
}

#[tokio::test]
async fn a_restart_compares_the_draft_with_the_file() {
    for (now, state) in [
        (PAIR.replace("one", "first"), "submitted"),
        (PAIR.replace("{8}", "{4}"), "cancelled"),
    ] {
        let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
        let (human, ai) = (server.client("human").await, server.client("ai").await);
        let (_, task) = draft(&human, &ai).await;
        let dir = server.dir.clone();
        let key = human.key.clone();
        drop((human, ai));
        server.stop().await;
        write(&dir.path().join("pair.tsx"), &now);
        let server = Server::tsx_in(dir, |_| {}).await;
        let human = resumed(&server, &key).await;
        assert_eq!(human.task(&task).await["state"], state);
        let read = human.ok("task.read", json!({ "task": task })).await;
        let expected = if state == "submitted" {
            drafted().replace("one", "first")
        } else {
            drafted()
        };
        assert_eq!(read["files"][0]["source"], expected);
        // Once more, now with what is left of it.
        let ai = server.client("ai").await;
        let (server, key) = restart(server, human, ai).await;
        let human = resumed(&server, &key).await;
        human.ok("task.rollback", json!({ "task": task })).await;
        assert_eq!(server.text("pair.tsx"), now);
    }
}

#[tokio::test]
async fn another_window_can_take_over_a_draft_that_nobody_answers_for() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    let params = json!({ "task": task });
    let other = server.client("human").await;
    assert_eq!(other.err("task.adopt", params.clone()).await, "forbidden");
    drop(other);
    let (server, _) = restart(server, human, ai).await;
    let human = server.client("human").await;
    let ai = server.client("ai").await;
    assert_eq!(
        human.err("task.rollback", params.clone()).await,
        "forbidden"
    );
    assert_eq!(ai.err("task.adopt", params.clone()).await, "forbidden");
    human.ok("task.adopt", params).await;
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), drafted());
}

#[tokio::test]
async fn an_unreadable_file_of_drafts_is_put_aside() {
    let dir = workspace(&[("pair.tsx", PAIR), (".nox-studio/drafts.json", "{ not")]);
    let server = Server::tsx_in(dir, |_| {}).await;
    let human = server.client("human").await;
    assert_eq!(human.open("pair.tsx").await.source, PAIR);
    let aside = server.path(".nox-studio/drafts.unreadable.json");
    assert_eq!(fs::read_to_string(aside).unwrap(), "{ not");
}
