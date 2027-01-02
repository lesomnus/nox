//! Drafts that wait for a person, while something else saves the file or the server restarts.

use std::fs;

use serde_json::{Value, json};

use crate::support::{Client, Document, Events, Server, begin, workspace, write};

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
async fn a_draft_without_its_changes_is_the_file_again() {
    let dense = PAIR
        .replace(">\n      <Text>one", "><Text>one")
        .replace("two</Text>\n    ", "two</Text>");
    let server = Server::tsx(&[("pair.tsx", &dense)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let pair = human.open("pair.tsx").await;
    let task = begin(&human, &ai, &[&pair]).await;
    let insert = json!({ "type": "insert", "id": "n0", "name": "Button" });
    let made = ai.batch(&task, json!([edit(&pair, insert)])).await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;
    amend(
        &human,
        &task,
        &made[0],
        json!({ "type": "remove", "id": "n3" }),
    )
    .await;
    let seen = human.task(&task).await;
    assert_eq!(seen["drafts"][0]["source"], dense);
    assert_eq!(seen["drafts"][0]["revision"], pair.revision);
    // It is still known, since this can be undone.
    human.ok("task.amend.undo", json!({ "task": task })).await;
    let seen = human.task(&task).await;
    assert_eq!(seen["drafts"][0]["source"], made[0].source);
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
async fn an_agent_takes_back_its_last_steps_and_not_those_of_the_person() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    let undo = |steps: u32| json!({ "task": task, "steps": steps });
    let current = async || ai.preview(&task).await["files"][0].clone();
    let revision = |file: &Value| Document {
        id: pair.id.clone(),
        revision: file["revision"].as_str().unwrap().into(),
        ..pair.clone()
    };

    // The next one is on top of what the person did by hand.
    let read = current().await;
    let more = set("n1", "content", json!("first"));
    ai.batch(&task, json!([edit(&revision(&read), more)])).await;
    let steps = ai.preview(&task).await["steps"].clone();
    assert_eq!(steps.as_array().unwrap().len(), 2);
    assert_eq!(steps[1]["commands"][0]["value"], "first");

    assert_eq!(human.err("task.undo", undo(1)).await, "forbidden");
    assert_eq!(ai.err("task.undo", undo(0)).await, "invalid_request");
    assert_eq!(ai.err("task.undo", undo(3)).await, "history_conflict");
    let done = ai.ok("task.undo", undo(1)).await;
    assert_eq!(done["files"][0]["source"], drafted());
    // The gap goes, and the text that the person wrote after it stays.
    let done = ai.ok("task.undo", undo(1)).await;
    assert_eq!(done["files"][0]["source"], PAIR.replace("two", "mine"));
    let read = ai.preview(&task).await;
    assert_eq!(read["steps"], json!([]));
    let left = read["commands"].as_array().unwrap();
    assert_eq!((left.len(), &left[0]["value"]), (1, &json!("mine")));
    assert_eq!(ai.err("task.undo", undo(1)).await, "history_conflict");
}

#[tokio::test]
async fn a_step_is_not_taken_back_under_what_the_person_changed_there() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    let mut now = pair.clone();
    let read = human.task(&task).await;
    now.revision = read["drafts"][0]["revision"].as_str().unwrap().into();
    amend(&human, &task, &now, set("n0", "gap", json!(32))).await;
    let undo = json!({ "task": task, "steps": 1 });
    assert_eq!(ai.err("task.undo", undo).await, "history_conflict");
    assert_eq!(human.task(&task).await["state"], "submitted");
}

#[tokio::test]
async fn an_approver_asks_for_more_on_a_draft() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    let other = server.client("ai").await;
    let more =
        |actor: &str, request: &str| json!({ "task": task, "actor": actor, "request": request });
    // Its own session is there, so nobody else gets it, and it has to know what for.
    assert_eq!(
        human.err("task.continue", more(&other.session, "x")).await,
        "delegation_invalid"
    );
    let empty = more(&ai.session, " ");
    assert_eq!(human.err("task.continue", empty).await, "invalid_request");
    let silent = json!({ "task": task, "actor": ai.session });
    assert_eq!(human.err("task.continue", silent).await, "invalid_request");
    let forbidden = ai.err("task.continue", more(&ai.session, "x")).await;
    assert_eq!(forbidden, "forbidden");

    let mut long = more(&ai.session, "More");
    long["context"] = json!("x".repeat(64_001));
    let refused = human.err("task.continue", long.clone()).await;
    assert_eq!(refused, "invalid_request");
    long["context"] = json!("What was found");
    human.ok("task.continue", long).await;
    let now = human.task(&task).await;
    assert_eq!(now["context"], "What was found");
    assert_eq!(now["state"], "submitted");
    assert_eq!(now["followUps"], json!(["More"]));
    assert_eq!(now["asked"], true);
    let submit = json!({ "task": task, "step": now["step"], "note": "Done." });
    let done = ai.ok("task.submit", submit).await;
    assert_eq!(done["task"]["asked"], false);
    assert_eq!(done["task"]["note"], "Done.");
}

#[tokio::test]
async fn an_answer_ends_a_task_without_a_change() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (_, task) = draft(&human, &ai).await;
    let answer = json!({ "task": task, "note": "Which address?" });
    let ended = ai.ok("task.rollback", answer).await;
    assert_eq!(ended["task"]["reason"], "answered");
    assert_eq!(ended["task"]["note"], "Which address?");
    assert_eq!(human.task(&task).await["state"], "rolled_back");
}

#[tokio::test]
async fn steps_can_be_taken_back_after_the_file_was_saved_and_after_a_restart() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    write(&server.path("pair.tsx"), &PAIR.replace("one", "saved"));
    human.read(&pair.id).await;
    assert_eq!(human.task(&task).await["state"], "submitted");
    let (server, key) = restart(server, human, ai).await;
    let (human, ai) = (resumed(&server, &key).await, server.client("ai").await);
    let continues = json!({ "task": task, "actor": ai.session });
    human.ok("task.continue", continues).await;
    let undo = json!({ "task": task, "steps": 1 });
    let done = ai.ok("task.undo", undo).await;
    let expected = PAIR.replace("one", "saved").replace("two", "mine");
    assert_eq!(done["files"][0]["source"], expected);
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

/// Closes a window, and lets the time pass in which it could have been a reload.
async fn close_window(server: &Server, of: &Client, stream: Events) {
    drop(stream);
    // The server hears of it a moment later.
    loop {
        let state = of.ok("state.read", json!({})).await;
        let sessions = state["sessions"].as_array().unwrap();
        let session = sessions.iter().find(|s| s["id"] == of.session).unwrap();
        if session["connected"] == false {
            break;
        }
        tokio::task::yield_now().await;
    }
    server.clock.advance(1_200);
    server.studio.tick();
}

#[tokio::test]
async fn a_draft_of_a_closed_window_is_offered_to_the_others() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let stream = human.subscribe().await;
    let (pair, task) = draft(&human, &ai).await;
    let other = server.client("human").await;
    let mut events = other.subscribe().await;
    let params = json!({ "task": task });
    assert_eq!(other.task(&task).await["unattended"], false);
    assert_eq!(other.err("task.adopt", params.clone()).await, "forbidden");

    close_window(&server, &human, stream).await;
    loop {
        let told = events.wait("task.changed").await;
        if told["task"]["unattended"] == true {
            break;
        }
    }
    assert_eq!(other.task(&task).await["state"], "submitted");
    // An agent does not decide about its own work.
    assert_eq!(ai.err("task.adopt", params.clone()).await, "forbidden");
    other.ok("task.adopt", params.clone()).await;
    let seen = other.task(&task).await;
    assert_eq!(
        (&seen["approver"], &seen["unattended"]),
        (&json!(other.session), &json!(false))
    );
    // The first window comes back, and only looks now.
    let _stream = human.subscribe().await;
    assert_eq!(human.err("task.amend.undo", params).await, "forbidden");
    let mut now = pair.clone();
    now.revision = seen["drafts"][0]["revision"].as_str().unwrap().into();
    amend(&other, &task, &now, set("n1", "content", json!("first"))).await;
    commit(&other, &task).await;
    assert_eq!(server.text("pair.tsx"), drafted().replace("one", "first"));
}

#[tokio::test]
async fn a_window_that_loads_again_keeps_its_draft() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let stream = human.subscribe().await;
    let (_, task) = draft(&human, &ai).await;
    let other = server.client("human").await;
    let params = json!({ "task": task });
    drop(stream);
    server.clock.advance(1_000);
    server.studio.tick();
    let stream = human.subscribe().await;
    server.clock.advance(60_000);
    server.studio.tick();
    assert_eq!(other.task(&task).await["unattended"], false);
    assert_eq!(other.err("task.adopt", params).await, "forbidden");

    // It also gets it back if nobody took it over meanwhile.
    close_window(&server, &human, stream).await;
    assert_eq!(other.task(&task).await["unattended"], true);
    let stream = human.subscribe().await;
    assert_eq!(other.task(&task).await["unattended"], false);
    close_window(&server, &human, stream).await;
    // By now the session is over.
    server.clock.advance(300_000);
    server.studio.tick();
    let other = server.client("human").await;
    let seen = other.task(&task).await;
    assert_eq!(
        (&seen["state"], &seen["unattended"]),
        (&json!("submitted"), &json!(true))
    );
    let human = resumed(&server, &human.key).await;
    commit(&human, &task).await;
    assert_eq!(server.text("pair.tsx"), drafted());
}

#[tokio::test]
async fn an_agent_that_is_done_after_the_window_closed_keeps_its_draft() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let pair = human.open("pair.tsx").await;
    let task = begin(&human, &ai, &[&pair]).await;
    ai.batch(&task, json!([edit(&pair, set("n0", "gap", json!(20)))]))
        .await;
    human.ok("session.close", json!({})).await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;
    server.clock.advance(5_000);
    let other = server.client("human").await;
    let seen = other.task(&task).await;
    assert_eq!(
        (&seen["state"], &seen["unattended"]),
        (&json!("submitted"), &json!(true))
    );
    // The window that takes it over is the one that gets it back.
    other.ok("task.adopt", json!({ "task": task })).await;
    let key = human.key.clone();
    drop(human);
    let (server, _) = restart(server, other, ai).await;
    let human = resumed(&server, &key).await;
    assert_ne!(human.task(&task).await["approver"], human.session);
}

#[tokio::test]
async fn anybody_can_discard_a_draft_after_a_word_to_confirm_it() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let _stream = human.subscribe().await;
    let (pair, task) = draft(&human, &ai).await;
    let other = server.client("human").await;
    let forced = json!({ "task": task, "force": true });
    assert_eq!(
        other.err("task.rollback", json!({ "task": task })).await,
        "forbidden"
    );
    let stranger = server.client("ai").await;
    assert_eq!(
        stranger.err("task.rollback", forced.clone()).await,
        "forbidden"
    );
    other.ok("task.rollback", forced.clone()).await;
    let seen = human.task(&task).await;
    assert_eq!(
        (&seen["state"], &seen["reason"]),
        (&json!("rolled_back"), &json!("discarded_elsewhere"))
    );
    assert_eq!(server.text("pair.tsx"), PAIR);

    // What a person changes by themselves is not for others to discard.
    let own = begin(&human, &human, &[&pair]).await;
    assert_eq!(
        other
            .err("task.rollback", json!({ "task": own, "force": true }))
            .await,
        "forbidden"
    );
}

/// Answers the next question about types with these errors. Returns what it was about.
async fn answer(tool: &Client, events: &mut Events, errors: Value) -> Value {
    let check = events.wait("check.requested").await["check"].clone();
    let asked = tool.ok("check.files", json!({ "check": check })).await;
    let params = json!({ "check": check, "errors": errors });
    tool.ok("check.resolve", params).await;
    asked["files"][0].clone()
}

#[tokio::test]
async fn the_errors_of_a_draft_stay_with_it_until_it_changes() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let tool = server.client("tool").await;
    let mut events = tool.subscribe().await;
    // Nobody asked for a check. The edit of the person is another version.
    let (pair, task) = draft(&human, &ai).await;
    let error = |line: u32| json!([{ "document": pair.id, "line": line, "message": "No." }]);
    let (first, last) = (events.wait("check.requested").await, error(4));
    let gone = tool.err("check.files", json!({ "check": first["check"] }));
    assert_eq!(gone.await, "invalid_request");
    assert_eq!(first["task"], json!(task));
    assert_eq!(human.task(&task).await["types"]["state"], "checking");
    let asked = answer(&tool, &mut events, last.clone()).await;
    assert_eq!(asked["source"], json!(drafted()));
    assert_eq!(asked["base"], json!(PAIR));
    let types = json!({ "state": "done", "count": 1, "errors": last });
    while events.wait("task.changed").await["task"]["types"] != types {}
    assert_eq!(human.task(&task).await["types"], types);

    // The errors stay in sight while the next version is looked at.
    human.ok("task.amend.undo", json!({ "task": task })).await;
    let now = human.task(&task).await["types"].clone();
    assert_eq!(
        (&now["state"], &now["count"]),
        (&json!("checking"), &json!(1))
    );
    answer(&tool, &mut events, json!([])).await;
    let now = human.task(&task).await["types"].clone();
    assert_eq!(now, json!({ "state": "done", "count": 0, "errors": [] }));

    human.ok("task.amend.redo", json!({ "task": task })).await;
    answer(&tool, &mut events, error(4)).await;
    drop((tool, events));
    let (server, key) = restart(server, human, ai).await;
    let human = resumed(&server, &key).await;
    assert_eq!(human.task(&task).await["types"], types);
}

#[tokio::test]
async fn an_error_can_be_in_a_file_that_the_draft_does_not_have() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let tool = server.client("tool").await;
    let mut events = tool.subscribe().await;
    let (pair, task) = draft(&human, &ai).await;
    events.wait("check.requested").await;
    let check = events.wait("check.requested").await["check"].clone();
    let at = |place: Value| {
        let mut error = json!({ "line": 2, "message": "No." });
        let places = place.as_object().unwrap().clone();
        error.as_object_mut().unwrap().extend(places);
        json!({ "check": check, "errors": [error] })
    };
    for place in [
        json!({}),
        json!({ "path": "" }),
        json!({ "path": "../main.tsx" }),
        json!({ "path": "/main.tsx" }),
        json!({ "path": "main.tsx", "document": pair.id }),
    ] {
        let refused = tool.err("check.resolve", at(place)).await;
        assert_eq!(refused, "invalid_request");
    }
    let given = at(json!({ "path": "src/main.tsx" }));
    tool.ok("check.resolve", given.clone()).await;
    let types = human.task(&task).await["types"].clone();
    assert_eq!(
        types,
        json!({ "state": "done", "count": 1, "errors": given["errors"] })
    );
}

#[tokio::test]
async fn a_draft_is_looked_at_once_somebody_can() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (pair, task) = draft(&human, &ai).await;
    assert_eq!(human.task(&task).await["types"]["state"], "unknown");
    let tool = server.client("tool").await;
    let mut events = tool.subscribe().await;
    assert_eq!(
        answer(&tool, &mut events, json!([])).await["document"],
        pair.id.as_str()
    );
    assert_eq!(human.task(&task).await["types"]["state"], "done");

    // One that gives no answer leaves the question open.
    human.ok("task.amend.undo", json!({ "task": task })).await;
    events.wait("check.requested").await;
    server.clock.advance(60_000);
    server.studio.refresh();
    assert_eq!(human.task(&task).await["types"]["state"], "failed");

    // It could not check, which is not the same as nothing to check with.
    for (unavailable, state) in [(false, "failed"), (true, "unknown")] {
        let way = if unavailable { "undo" } else { "redo" };
        let edit = format!("task.amend.{way}");
        human.ok(&edit, json!({ "task": task })).await;
        let check = events.wait("check.requested").await["check"].clone();
        let params = json!({ "check": check, "problem": "No.", "unavailable": unavailable });
        tool.ok("check.resolve", params).await;
        assert_eq!(human.task(&task).await["types"]["state"], state);
    }
    // Nobody waits for it again, until another development server is there.
    human.ok("task.amend.redo", json!({ "task": task })).await;
    assert_eq!(human.task(&task).await["types"]["state"], "unknown");
    drop((tool, events));
    let tool = server.client("tool").await;
    let mut events = tool.subscribe().await;
    answer(&tool, &mut events, json!([])).await;
    assert_eq!(human.task(&task).await["types"]["state"], "done");
}

#[tokio::test]
async fn only_the_person_writes_a_whole_style_sheet() {
    const CSS: &str = ".a {\n  gap: 4px;\n}\n\n.b {\n  gap: 8px;\n}\n";
    let server = Server::tsx(&[("card.module.css", CSS)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let sheet = human.open("card.module.css").await;
    let lease = json!({ "document": sheet.id, "token": human.acquire(&sheet.id).await });
    let params = json!({
        "summary": "More room",
        "actor": ai.session,
        "targets": [{ "document": sheet.id }],
        "operations": ["set"],
        "code": ["jsx", "logic"],
        "review": true,
        "leases": [lease],
    });
    let begun = human.ok("task.begin", params).await;
    let task = begun["task"]["id"].as_str().unwrap().to_owned();
    let whole = |code: &str| json!({ "type": "replace_sheet", "code": code });
    let params = json!({ "task": task, "edits": [edit(&sheet, whole(""))] });
    assert_eq!(ai.err("task.batch", params).await, "operation_denied");
    let wide = json!([
        edit(&sheet, set("r0", "gap", json!(5))),
        edit(&sheet, set("r1", "gap", json!(9))),
    ]);
    let made = ai.batch(&task, wide).await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    ai.ok("task.submit", json!({ "task": task, "step": step }))
        .await;

    let broken =
        json!({ "task": task, "summary": "by hand", "edits": [edit(&made[0], whole(".a {"))] });
    assert_eq!(human.err("task.amend", broken).await, "edit_rejected");
    amend(&human, &task, &made[0], whole(&CSS.replace("8px", "9px"))).await;
    let source = async || human.task(&task).await["drafts"][0]["source"].clone();
    assert_eq!(source().await, CSS.replace("8px", "9px"));
    human.ok("task.amend.undo", json!({ "task": task })).await;
    assert_eq!(
        source().await,
        CSS.replace("4px", "5px").replace("8px", "9px")
    );
    human.ok("task.amend.redo", json!({ "task": task })).await;
    commit(&human, &task).await;
    assert_eq!(server.text("card.module.css"), CSS.replace("8px", "9px"));
}
