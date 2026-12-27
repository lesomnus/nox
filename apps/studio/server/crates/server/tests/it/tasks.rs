use serde_json::{Value, json};

use crate::support::*;

const CARD: &str = "function Card() { gap=8 } function Badge() { size=1 }";

async fn pair(files: &[(&str, &str)]) -> (Server, Client, Client) {
    let server = Server::start(files).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    (server, human, ai)
}

#[tokio::test]
async fn a_task_changes_memory_until_it_is_committed() {
    let (server, human, _) = pair(&[("card.tsx", "gap=8 pad=1")]).await;
    let watcher = server.client("human").await;
    let mut events = watcher.subscribe().await;
    let card = human.open("card.tsx").await;
    let task = begin(&human, &human, &[&card]).await;
    let commit = |step| json!({ "task": task, "step": step });

    let edit = json!({ "task": task, "edit": set(&card, "gap=8", "gap=12") });
    let applied = human.ok("task.apply", edit.clone()).await;
    assert_eq!(applied["files"][0]["source"], "gap=12 pad=1");
    assert_eq!(applied["task"]["state"], "editing");
    let draft = events.wait("task.draft").await;
    assert_eq!(draft["drafts"][0]["source"], "gap=12 pad=1");
    assert_eq!(server.text("card.tsx"), "gap=8 pad=1");
    assert_eq!(human.read(&card.id).await.source, "gap=8 pad=1");

    // The same edit under a new request ID was made for an older draft.
    assert_eq!(human.err("task.apply", edit).await, "revision_conflict");
    assert_eq!(human.err("task.commit", commit(1)).await, "not_previewed");

    // Anyone can look, but looking does not move the task on.
    let seen = watcher.preview(&task).await;
    assert_eq!(seen["files"][0]["source"], "gap=12 pad=1");
    assert_eq!(seen["files"][0]["baseSource"], "gap=8 pad=1");
    assert_eq!(seen["task"]["state"], "editing");
    let seen = human.preview(&task).await;
    assert_eq!(seen["task"]["state"], "previewed");
    assert_eq!(seen["commands"][0]["type"], "set");

    // An edit after the preview needs another preview.
    let draft = Document {
        revision: seen["files"][0]["revision"].as_str().unwrap().into(),
        ..card.clone()
    };
    human
        .batch(&task, json!([set(&draft, "pad=1", "pad=2")]))
        .await;
    assert_eq!(human.err("task.commit", commit(1)).await, "not_previewed");
    human.preview(&task).await;
    assert_eq!(human.err("task.commit", commit(1)).await, "not_previewed");
    let done = human.ok("task.commit", commit(2)).await;
    assert_eq!(done["task"]["state"], "committed");
    assert_eq!(server.text("card.tsx"), "gap=12 pad=2");
    let changed = events.wait("document.changed").await;
    assert_eq!(
        changed["origin"],
        json!({ "kind": "commit", "session": human.session, "task": task })
    );
    // The human still holds the lease and can go on.
    assert_eq!(human.owner(&card).await, Some(human.session.clone()));
    assert_eq!(human.err("task.commit", commit(2)).await, "task_closed");
}

#[tokio::test]
async fn a_failing_command_leaves_nothing_of_its_batch() {
    let (server, human, _) = pair(&[("a.tsx", "one two"), ("b.tsx", "three")]).await;
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    let task = begin(&human, &human, &[&a, &b]).await;
    for bad in ["missing", "panic"] {
        let last = if bad == "panic" {
            set(&b, "three", "panic")
        } else {
            set(&b, bad, "x")
        };
        let edits = json!([set(&a, "one", "1"), set(&a, "two", "2"), last]);
        let params = json!({ "task": task, "edits": edits });
        let reply = human.call("task.batch", params).await;
        let expected = if bad == "panic" {
            "engine_failed"
        } else {
            "edit_rejected"
        };
        assert_eq!(reply["error"]["code"], expected);
        if bad == "missing" {
            assert_eq!(reply["error"]["details"]["index"], 2);
        }
        let seen = human.preview(&task).await;
        for file in seen["files"].as_array().unwrap() {
            assert_eq!(file["source"], file["baseSource"]);
        }
        assert_eq!(seen["task"]["step"], 0);
        assert_eq!(seen["commands"], json!([]));
    }
    // An engine that cannot follow nodes refuses to guess after a move.
    let moved = json!({
        "document": a.id, "revision": a.revision, "type": "move", "id": "one", "to": "two",
    });
    let params = json!({ "task": task, "edits": [moved, set(&a, "one", "1")] });
    assert_eq!(human.err("task.batch", params).await, "edit_rejected");

    // The task is still usable.
    let edits = json!([
        set(&a, "one", "1"),
        set(&a, "two", "2"),
        set(&b, "three", "3")
    ]);
    human.batch(&task, edits).await;
    human.commit(&task).await;
    assert_eq!(server.text("a.tsx"), "1 2");
    assert_eq!(server.text("b.tsx"), "3");
}

#[tokio::test]
async fn an_ai_works_inside_the_granted_scope_and_returns_the_file() {
    let (server, human, ai) = pair(&[("card.tsx", CARD), ("b.tsx", "b")]).await;
    let third = server.client("human").await;
    let (card, b) = (human.open("card.tsx").await, human.open("b.tsx").await);
    let lease = json!({ "document": card.id, "token": human.acquire(&card.id).await });
    let params = json!({
        "summary": "Widen the gap",
        "actor": ai.session,
        "targets": [{ "document": card.id, "components": ["Card"] }],
        "operations": ["set"],
        "leases": [lease],
    });
    // An AI cannot grant itself anything.
    assert_eq!(ai.err("task.begin", params.clone()).await, "forbidden");
    let task = human.ok("task.begin", params).await["task"].clone();
    let id = task["id"].as_str().unwrap();
    assert_eq!(task["approver"], human.session);
    assert_eq!(ai.owner(&card).await, Some(ai.session.clone()));

    let apply = |edit| json!({ "task": id, "edit": edit });
    let good = set(&card, "gap=8", "gap=12");
    assert_eq!(
        human.err("task.apply", apply(good.clone())).await,
        "forbidden"
    );
    let insert = json!({
        "document": card.id, "revision": card.revision, "type": "insert", "id": "gap=8", "name": "x",
    });
    assert_eq!(
        ai.err("task.apply", apply(insert)).await,
        "operation_denied"
    );
    let other = set(&card, "size=1", "size=2");
    assert_eq!(ai.err("task.apply", apply(other)).await, "out_of_scope");
    assert_eq!(
        ai.err("task.apply", apply(set(&b, "b", "x"))).await,
        "out_of_scope"
    );
    let save = json!({
        "document": card.id, "token": 1, "baseRevision": card.revision, "source": "x",
    });
    assert_eq!(ai.err("document.save", save).await, "forbidden");
    // Neither can it take files nobody assigned to it.
    let want = json!({ "documents": [b.id] });
    assert_eq!(ai.err("lease.acquire", want).await, "out_of_scope");

    ai.ok("task.apply", apply(good)).await;
    ai.commit(id).await;
    assert!(server.text("card.tsx").contains("gap=12"));
    // The lease went straight back to the human.
    assert_eq!(third.owner(&card).await, Some(human.session.clone()));
}

#[tokio::test]
async fn widening_the_scope_takes_a_request_an_approval_and_a_lease() {
    let (server, human, ai) = pair(&[("card.tsx", CARD), ("b.tsx", "b"), ("c.tsx", "c")]).await;
    let (card, b, c) = (
        human.open("card.tsx").await,
        human.open("b.tsx").await,
        human.open("c.tsx").await,
    );
    let task = begin(&human, &ai, &[&card]).await;
    let expand = |document: &Document| {
        json!({
            "task": task,
            "targets": [{ "document": document.id }],
            "reason": "The label lives there",
        })
    };
    let edit = json!({ "task": task, "edit": set(&b, "b", "b2") });
    let want = json!({ "documents": [b.id] });

    // Denied: the scope stays as it was.
    let asked = ai.ok("task.expand", expand(&b)).await;
    let request = asked["task"]["expansion"]["id"].as_str().unwrap();
    assert_eq!(ai.err("task.expand", expand(&c)).await, "expansion_pending");
    let answer = |id: &str, approve| json!({ "task": task, "expansion": id, "approve": approve });
    assert_eq!(
        ai.err("task.resolve", answer(request, true)).await,
        "forbidden"
    );
    let denied = human.ok("task.resolve", answer(request, false)).await;
    assert_eq!(denied["task"]["decisions"][request], false);
    assert_eq!(denied["task"]["targets"].as_array().unwrap().len(), 1);
    assert_eq!(ai.err("task.apply", edit.clone()).await, "out_of_scope");
    assert_eq!(ai.err("lease.acquire", want.clone()).await, "out_of_scope");
    assert_eq!(
        human.err("task.resolve", answer(request, true)).await,
        "expansion_not_found"
    );

    // The same request has its answer already, and nobody is asked again.
    let again = ai.ok("task.expand", expand(&b)).await;
    assert_eq!(again["expansion"], request);
    assert_eq!(again["task"]["expansion"], json!(null));

    // Approved, but someone else is editing the file.
    let mut reasoned = expand(&b);
    reasoned["reason"] = json!("It is what was asked for");
    let asked = ai.ok("task.expand", reasoned.clone()).await;
    let open = ai.ok("task.expand", reasoned).await;
    assert_eq!(open["expansion"], asked["expansion"]);
    let request = asked["task"]["expansion"]["id"].as_str().unwrap();
    human.ok("task.resolve", answer(request, true)).await;
    let mine = human.acquire(&b.id).await;
    assert_eq!(ai.err("task.apply", edit.clone()).await, "lease_required");
    let attach = json!({ "task": task, "leases": [{ "document": b.id, "token": mine }] });
    assert_eq!(ai.err("task.attach", attach).await, "lease_held");
    let release = json!({ "leases": [{ "document": b.id, "token": mine }] });
    human.ok("lease.release", release).await;
    let token = ai.acquire(&b.id).await;
    // Holding the lease is not enough either; the file has to join the transaction.
    assert_eq!(ai.err("task.apply", edit.clone()).await, "lease_required");
    let attach = json!({ "task": task, "leases": [{ "document": b.id, "token": token }] });
    ai.ok("task.attach", attach).await;
    ai.ok("task.apply", edit).await;
    ai.commit(&task).await;
    assert_eq!(server.text("b.tsx"), "b2");
    // The first file came from the human; the second was free before.
    assert_eq!(human.owner(&card).await, Some(human.session.clone()));
    assert_eq!(human.owner(&b).await, None);
}

#[tokio::test]
async fn either_side_can_roll_back_and_the_draft_is_gone() {
    let (server, human, ai) = pair(&[("a.tsx", "one")]).await;
    let stranger = server.client("human").await;
    let a = human.open("a.tsx").await;
    for who in [&human, &ai] {
        let task = begin(&human, &ai, &[&a]).await;
        ai.batch(&task, json!([set(&a, "one", "two")])).await;
        let params = json!({ "task": task });
        assert_eq!(
            stranger.err("task.rollback", params.clone()).await,
            "forbidden"
        );
        who.ok("task.rollback", params.clone()).await;
        assert_eq!(who.err("task.rollback", params).await, "task_closed");
        let seen = human.task(&task).await;
        assert_eq!(seen["state"], "rolled_back");
        assert_eq!(seen["drafts"], json!([]));
        assert_eq!(server.text("a.tsx"), "one");
        assert_eq!(human.owner(&a).await, Some(human.session.clone()));
    }
}

#[tokio::test]
async fn an_external_save_discards_the_draft_and_is_kept() {
    let (server, human, ai) = pair(&[("a.tsx", "one"), ("b.tsx", "b")]).await;
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    let task = begin(&human, &ai, &[&a, &b]).await;
    let mut events = human.subscribe().await;
    let edits = json!([set(&a, "one", "two"), set(&b, "b", "b2")]);
    ai.batch(&task, edits).await;
    let step = ai.preview(&task).await["task"]["step"].clone();
    write(&server.path("a.tsx"), "from the IDE");
    let commit = json!({ "task": task, "step": step });
    let reply = ai.call("task.commit", commit).await;
    assert_eq!(reply["error"]["code"], "task_closed");
    assert_eq!(reply["error"]["details"]["reason"], "external_change");
    assert_eq!(server.text("a.tsx"), "from the IDE");
    assert_eq!(server.text("b.tsx"), "b");
    loop {
        let changed = events.wait("task.changed").await;
        if changed["task"]["state"] == "cancelled" {
            assert_eq!(changed["task"]["reason"], "external_change");
            break;
        }
    }
    // What was in it can still be read, until the person does not want it any more.
    let params = json!({ "task": task });
    let kept = human.ok("task.read", params.clone()).await;
    let files = kept["files"].as_array().unwrap();
    let kept = files.iter().find(|f| f["path"] == "a.tsx").unwrap();
    assert_eq!(kept["source"], "two");
    assert_eq!(kept["baseSource"], "one");
    human.ok("task.rollback", params.clone()).await;
    // Rolling back does not bring the old text back.
    assert_eq!(human.err("task.rollback", params).await, "task_closed");
    assert_eq!(server.text("a.tsx"), "from the IDE");
    for document in [&a, &b] {
        assert_eq!(human.owner(document).await, Some(human.session.clone()));
    }
}

#[tokio::test]
async fn losing_the_lease_discards_the_draft() {
    let (server, human, ai) = pair(&[("a.tsx", "one"), ("b.tsx", "b")]).await;
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    let _connected = human.subscribe().await;
    let edits = json!([set(&a, "one", "two")]);

    let task = begin(&human, &ai, &[&a, &b]).await;
    ai.batch(&task, edits.clone()).await;
    server.clock.advance(60_000);
    let reply = ai.call("task.preview", json!({ "task": task })).await;
    assert_eq!(reply["error"]["details"]["reason"], "expired");
    assert_eq!(human.owner(&b).await, Some(human.session.clone()));

    let task = begin(&human, &ai, &[&a, &b]).await;
    ai.batch(&task, edits.clone()).await;
    human
        .ok("lease.reclaim", json!({ "documents": [a.id, b.id] }))
        .await;
    assert_eq!(human.task(&task).await["reason"], "reclaimed");
    for document in [&a, &b] {
        assert_eq!(human.owner(document).await, Some(human.session.clone()));
    }

    let task = begin(&human, &ai, &[&a, &b]).await;
    ai.batch(&task, edits.clone()).await;
    ai.ok("session.close", json!({})).await;
    assert_eq!(human.task(&task).await["reason"], "session_closed");

    let task = begin(&human, &human, &[&a]).await;
    human.batch(&task, edits).await;
    let token = human.acquire(&a.id).await;
    let release = json!({ "leases": [{ "document": a.id, "token": token }] });
    human.ok("lease.release", release).await;
    assert_eq!(human.task(&task).await["reason"], "released");
    assert_eq!(human.owner(&a).await, None);
    assert_eq!(server.text("a.tsx"), "one");
}

#[tokio::test]
async fn unfinished_human_edits_are_settled_before_the_ai_takes_over() {
    let (server, human, ai) = pair(&[("a.tsx", "one")]).await;
    let a = human.open("a.tsx").await;
    let own = begin(&human, &human, &[&a]).await;
    human.batch(&own, json!([set(&a, "one", "typed")])).await;
    // Nothing else may change the file under an open task.
    let params = human.save_params(&a, "x").await;
    assert_eq!(human.err("document.save", params).await, "document_busy");

    let task = begin(&human, &ai, &[&a]).await;
    assert_eq!(human.task(&own).await["state"], "committed");
    assert_eq!(server.text("a.tsx"), "typed");
    let a = ai.read(&a.id).await;
    ai.batch(&task, json!([set(&a, "typed", "by AI")])).await;
    ai.commit(&task).await;
    assert_eq!(server.text("a.tsx"), "by AI");

    let a = human.read(&a.id).await;
    let own = begin(&human, &human, &[&a]).await;
    human.batch(&own, json!([set(&a, "by AI", "typo")])).await;
    let params = json!({
        "leases": [{ "document": a.id, "token": human.acquire(&a.id).await }],
        "to": ai.session,
        "settle": "rollback",
    });
    human.ok("lease.delegate", params).await;
    assert_eq!(human.task(&own).await["state"], "rolled_back");
    assert_eq!(server.text("a.tsx"), "by AI");

    // A task can also start on leases that were delegated earlier.
    let state = human.ok("state.read", json!({})).await;
    let params = json!({
        "summary": "Continue",
        "actor": ai.session,
        "targets": [{ "document": a.id }],
        "operations": ["set"],
        "leases": [{ "document": a.id, "token": state["leases"][0]["token"] }],
    });
    human.ok("task.begin", params).await;
}

#[tokio::test]
async fn a_failed_commit_can_be_tried_again() {
    let disk = BrokenDisk::failing(1, false);
    let server = Server::with(workspace(&[("a.tsx", "one")]), disk, |_| {}).await;
    let human = server.client("human").await;
    let a = human.open("a.tsx").await;
    let task = begin(&human, &human, &[&a]).await;
    human.batch(&task, json!([set(&a, "one", "two")])).await;
    human.preview(&task).await;
    let commit = json!({ "task": task, "step": 1 });
    let failed = human.send("c1", "task.commit", commit.clone()).await;
    assert_eq!(failed.1["error"]["code"], "io_error");
    // A resent request repeats the answer; a new request tries again.
    assert_eq!(
        human.send("c1", "task.commit", commit.clone()).await,
        failed
    );
    assert_eq!(human.task(&task).await["state"], "previewed");
    assert_eq!(server.text("a.tsx"), "one");
    human.ok("task.commit", commit).await;
    assert_eq!(server.text("a.tsx"), "two");
}

#[tokio::test]
async fn a_snapshot_contains_unfinished_drafts() {
    let (_server, human, ai) = pair(&[("a.tsx", "one")]).await;
    let a = human.open("a.tsx").await;
    let task = begin(&human, &ai, &[&a]).await;
    ai.batch(&task, json!([set(&a, "one", "two")])).await;
    let events = human.subscribe().await;
    let seen = &events.snapshot["state"]["tasks"][0];
    assert_eq!(seen["id"], task);
    assert_eq!(seen["drafts"][0]["source"], "two");
    assert_eq!(events.snapshot["state"]["documents"][0]["source"], "one");
}

#[tokio::test]
async fn a_change_can_complete_the_one_before() {
    let server = Server::start(&[("a.tsx", "one")]).await;
    let (human, other) = (server.client("human").await, server.client("human").await);
    let a = human.open("a.tsx").await;
    let run = async |client: &Client, old: &str, new: &str, extend: Option<&Value>| {
        let doc = client.read(&a.id).await;
        let edits = json!([set(&doc, old, new)]);
        let mut params = json!({ "summary": format!("to {new}"), "edits": edits });
        if let Some(entry) = extend {
            params["extend"] = entry.clone();
        }
        client.ok("task.run", params).await["entry"].clone()
    };
    let count = async || {
        let state = human.ok("state.read", json!({})).await;
        state["history"]["entries"].as_array().unwrap().len()
    };
    let first = run(&human, "one", "two", None).await;
    assert_eq!(run(&human, "two", "three", Some(&first)).await, first);
    let entry = human.ok("history.read", json!({ "entry": first })).await["entry"].clone();
    assert_eq!(entry["summary"], "to two");
    assert_eq!(entry["commands"].as_array().unwrap().len(), 2);
    assert_eq!(entry["files"][0]["before"], "one");
    assert_eq!(entry["files"][0]["after"], "three");
    assert_eq!(count().await, 1);

    // It is a step of its own once somebody else changed the file, or for somebody else.
    let theirs = run(&other, "three", "four", Some(&first)).await;
    assert_ne!(theirs, first);
    let mine = run(&human, "four", "five", Some(&first)).await;
    assert_ne!(mine, first);
    assert_eq!(count().await, 3);

    // One undo takes back all of it.
    let token = human.acquire(&a.id).await;
    let leases = json!({ "leases": [{ "document": a.id, "token": token }] });
    human.ok("history.undo", leases).await;
    assert_eq!(server.text("a.tsx"), "four");
    // An entry that was undone is not completed.
    assert_ne!(run(&human, "four", "six", Some(&mine)).await, mine);
}

#[tokio::test]
async fn one_request_can_make_and_save_a_change() {
    let server = Server::start(&[("a.tsx", "gap=8"), ("b.tsx", "pad=1")]).await;
    let (human, other) = (server.client("human").await, server.client("human").await);
    let (a, b) = (human.open("a.tsx").await, human.open("b.tsx").await);
    let run = |edits: Value| json!({ "summary": "both", "edits": edits });
    let params = run(json!([set(&a, "8", "12"), set(&b, "1", "2")]));
    let done = human.ok("task.run", params.clone()).await;
    assert_eq!(done["task"]["state"], "committed");
    assert_eq!(done["files"].as_array().unwrap().len(), 2);
    assert_eq!(server.text("a.tsx"), "gap=12");
    assert_eq!(server.text("b.tsx"), "pad=2");
    // Everything is given back, and it is one step in the history.
    assert_eq!(other.owner(&a).await, None);
    let state = human.ok("state.read", json!({})).await;
    assert_eq!(state["history"]["entries"][0]["id"], done["entry"]);

    // A refusal leaves nothing behind.
    assert_eq!(human.err("task.run", params).await, "revision_conflict");
    let a = human.read(&a.id).await;
    let refused = run(json!([set(&a, "nothing", "x")]));
    assert_eq!(human.err("task.run", refused).await, "edit_rejected");
    assert_eq!(other.owner(&a).await, None);
    let token = other.acquire(&a.id).await;
    let params = run(json!([set(&a, "12", "16")]));
    assert_eq!(human.err("task.run", params.clone()).await, "lease_held");
    let lease = json!({ "leases": [{ "document": a.id, "token": token }] });
    other.ok("lease.release", lease).await;

    // A lease that was held before stays.
    human.acquire(&a.id).await;
    human.ok("task.run", params).await;
    assert_eq!(human.owner(&a).await.as_ref(), Some(&human.session));
    let ai = server.client("ai").await;
    let params = run(json!([set(&b, "1", "2")]));
    assert_eq!(ai.err("task.run", params).await, "out_of_scope");
}

#[tokio::test]
async fn a_person_can_commit_what_the_answer_to_a_batch_showed() {
    let server = Server::start(&[("a.tsx", "gap=8")]).await;
    let human = server.client("human").await;
    let a = human.open("a.tsx").await;
    let task = begin(&human, &human, &[&a]).await;
    human.batch(&task, json!([set(&a, "8", "12")])).await;
    let commit = |step: u64| json!({ "task": task, "step": step, "shown": true });
    assert_eq!(human.err("task.commit", commit(0)).await, "not_previewed");
    human.ok("task.commit", commit(1)).await;
    assert_eq!(server.text("a.tsx"), "gap=12");

    let ai = server.client("ai").await;
    let a = human.read(&a.id).await;
    let task = begin(&human, &ai, &[&a]).await;
    ai.batch(&task, json!([set(&a, "12", "16")])).await;
    let params = json!({ "task": task, "step": 1, "shown": true });
    assert_eq!(ai.err("task.commit", params).await, "not_previewed");
}
