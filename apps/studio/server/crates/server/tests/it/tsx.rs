//! Edits of real TSX with the engine of the binary, over HTTP.

use serde_json::{Value, json};

use crate::support::*;

const CARD: &str = r#"import { Stack, Text } from "@lesomnus/nox";

// 카드 🎨 comment
export default function Card() {
  return (
    <Stack gap={8}>
      <Text>안녕하세요 👋</Text>
      <Text variant="muted">둘째 줄 👩‍👩‍👧</Text>
    </Stack>
  );
}

export function Badge() {
  return <Text>new</Text>;
}
"#;

fn edit(document: &Document, command: Value) -> Value {
    let mut edit = json!({ "document": document.id, "revision": document.revision });
    for (name, value) in command.as_object().unwrap() {
        edit[name] = value.clone();
    }
    edit
}

async fn change(client: &Client, document: &Document, commands: Value) -> Value {
    let task = begin(client, client, &[document]).await;
    let commands = commands.as_array().unwrap().iter();
    let edits: Vec<_> = commands.map(|c| edit(document, c.clone())).collect();
    let applied = client
        .ok("task.batch", json!({ "task": task, "edits": edits }))
        .await;
    client.commit(&task).await;
    applied["files"][0].clone()
}

#[tokio::test]
async fn set_insert_and_move_change_only_their_part_of_the_file() {
    let server = Server::tsx(&[("카드/card.tsx", CARD)]).await;
    let human = server.client("human").await;
    let opened = human
        .ok("document.open", json!({ "path": "카드/card.tsx" }))
        .await;
    let model = &opened["document"]["model"];
    assert_eq!(model["layers"][0]["name"], "Stack");
    assert_eq!(model["layers"][1]["fields"][0]["value"], "안녕하세요 👋");
    assert_eq!(model["revision"], opened["document"]["revision"]);
    let mut card = Document::from(&opened["document"]);
    let path = "카드/card.tsx";

    let mut expected = CARD.replace("gap={8}", "gap={12.5}");
    let set = json!([{ "type": "set", "id": "n0", "name": "gap", "value": 12.5 }]);
    let file = change(&human, &card, set).await;
    assert_eq!(server.text(path), expected);
    assert_eq!(file["model"]["layers"][0]["fields"][1]["value"], 12.5);
    card = human.read(&card.id).await;

    expected = expected.replace("안녕하세요 👋", "반가워요 🎉");
    let set = json!([{ "type": "set", "id": "n1", "name": "content", "value": "반가워요 🎉" }]);
    change(&human, &card, set).await;
    assert_eq!(server.text(path), expected);
    card = human.read(&card.id).await;

    expected = expected
        .replace("{ Stack, Text }", "{ Stack, Text, Divider }")
        .replace("    </Stack>", "      <Divider />\n    </Stack>");
    let insert = json!([{ "type": "insert", "id": "n0", "name": "Divider" }]);
    change(&human, &card, insert).await;
    assert_eq!(server.text(path), expected);
    card = human.read(&card.id).await;

    // Undo restores the bytes from before the insert.
    let lease = json!({ "document": card.id, "token": human.acquire(&card.id).await });
    human.ok("history.undo", json!({ "leases": [lease] })).await;
    card = human.read(&card.id).await;
    let before = expected
        .replace(", Divider", "")
        .replace("      <Divider />\n", "");
    assert_eq!(server.text(path), before);

    // The IDs of a batch are those from before it. The set follows the moved node.
    let batch = json!([
        { "type": "move", "id": "n2", "to": "n1" },
        { "type": "set", "id": "n2", "name": "variant", "value": "heading" },
        { "type": "set", "id": "n1", "name": "content", "value": "아래 ⬇️" },
    ]);
    let file = change(&human, &card, batch).await;
    let moved = before.replace(
        "<Text>반가워요 🎉</Text>\n      <Text variant=\"muted\">둘째 줄 👩‍👩‍👧</Text>",
        "<Text variant=\"heading\">둘째 줄 👩‍👩‍👧</Text>\n      <Text>아래 ⬇️</Text>",
    );
    assert_ne!(moved, before);
    assert_eq!(server.text(path), moved);
    assert_eq!(
        file["nodes"],
        json!([
            { "from": "n0", "to": "n0" },
            { "from": "n1", "to": "n2" },
            { "from": "n2", "to": "n1" },
            { "from": "n3", "to": "n3" },
        ])
    );
}

#[tokio::test]
async fn a_refused_command_names_its_reason_and_leaves_nothing() {
    let server = Server::tsx(&[("card.tsx", CARD)]).await;
    let human = server.client("human").await;
    let card = human.open("card.tsx").await;
    let task = begin(&human, &human, &[&card]).await;
    let edits = json!([
        edit(&card, json!({ "type": "move", "id": "n1", "to": "n2" })),
        edit(
            &card,
            json!({ "type": "set", "id": "n0", "name": "gap", "value": -1 })
        ),
    ]);
    let reply = human
        .call("task.batch", json!({ "task": task, "edits": edits }))
        .await;
    assert_eq!(reply["error"]["code"], "edit_rejected");
    assert_eq!(reply["error"]["details"]["index"], 1);
    assert_eq!(reply["error"]["details"]["reason"], "invalid_value");
    assert_eq!(human.preview(&task).await["files"][0]["source"], CARD);
    // History is not an edit.
    let undo = edit(&card, json!({ "type": "undo" }));
    let params = json!({ "task": task, "edit": undo });
    assert_eq!(human.err("task.apply", params).await, "invalid_request");
}

#[tokio::test]
async fn a_task_limited_to_a_component_cannot_touch_another() {
    let server = Server::tsx(&[("card.tsx", CARD)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let card = human.open("card.tsx").await;
    let lease = json!({ "document": card.id, "token": human.acquire(&card.id).await });
    let begun = human
        .ok(
            "task.begin",
            json!({
                "summary": "배지 문구",
                "actor": ai.session,
                "targets": [{ "document": card.id, "components": ["Badge"] }],
                "operations": ["set"],
                "leases": [lease],
            }),
        )
        .await;
    let task = &begun["task"]["id"];
    let set = |id: &str| {
        let command = json!({ "type": "set", "id": id, "name": "content", "value": "새 글" });
        json!({ "task": task, "edit": edit(&card, command) })
    };
    assert_eq!(ai.err("task.apply", set("n1")).await, "out_of_scope");
    ai.ok("task.apply", set("n3")).await;
    ai.commit(task.as_str().unwrap()).await;
    assert_eq!(server.text("card.tsx"), CARD.replace(">new<", ">새 글<"));
}

#[tokio::test]
async fn edits_from_the_base_replace_each_other() {
    let server = Server::tsx(&[("card.tsx", CARD)]).await;
    let human = server.client("human").await;
    let card = human.open("card.tsx").await;
    let task = begin(&human, &human, &[&card]).await;
    let drag = |commands: Value| {
        let commands = commands.as_array().unwrap().iter();
        let edits: Vec<_> = commands.map(|c| edit(&card, c.clone())).collect();
        json!({ "task": task, "edits": edits, "fromBase": true })
    };
    let forth = json!([{ "type": "move", "id": "n1", "to": "n2" }]);
    human.ok("task.batch", drag(forth)).await;
    let scrub = |value: u32| json!([{ "type": "set", "id": "n0", "name": "gap", "value": value }]);
    for value in [9, 10, 11] {
        human.ok("task.batch", drag(scrub(value))).await;
    }
    let shown = human.preview(&task).await;
    let expected = CARD.replace("gap={8}", "gap={11}");
    assert_eq!(shown["files"][0]["source"], expected);
    assert_eq!(shown["commands"].as_array().unwrap().len(), 1);
    // Without the flag, the same revision is out of date.
    let params = json!({ "task": task, "edits": drag(scrub(12))["edits"] });
    assert_eq!(human.err("task.batch", params).await, "revision_conflict");
    human.commit(&task).await;
    assert_eq!(server.text("card.tsx"), expected);
}

#[tokio::test]
async fn the_preview_is_the_working_document() {
    let server = Server::tsx(&[("card.tsx", CARD)]).await;
    let (human, viewer) = (server.client("human").await, server.client("human").await);
    let card = human.open("card.tsx").await;
    let show = json!({ "document": card.id });
    let shown = viewer.ok("document.preview", show.clone()).await;
    assert_eq!(shown["revision"], card.revision);
    assert_eq!(shown["task"], Value::Null);
    let code = shown["code"].as_str().unwrap();
    assert!(code.contains("<Stack data-nox-node=\"n0\" gap={8}>"));
    assert!(code.contains("export const __nox="));

    let task = begin(&human, &human, &[&card]).await;
    let command = json!({ "type": "set", "id": "n0", "name": "gap", "value": 20 });
    let applied = human
        .ok(
            "task.apply",
            json!({ "task": task, "edit": edit(&card, command) }),
        )
        .await;
    let shown = viewer.ok("document.preview", show.clone()).await;
    assert_eq!(shown["revision"], applied["files"][0]["revision"]);
    assert_eq!(shown["savedRevision"], card.revision);
    assert_eq!(shown["task"], json!(task));
    assert_eq!(shown["model"], applied["files"][0]["model"]);
    assert!(shown["code"].as_str().unwrap().contains("gap={20}"));
    assert_eq!(server.text("card.tsx"), CARD);
    let old = json!({ "document": card.id, "revision": card.revision });
    assert_eq!(
        viewer.err("document.preview", old).await,
        "revision_conflict"
    );

    human.ok("task.rollback", json!({ "task": task })).await;
    let shown = viewer.ok("document.preview", show.clone()).await;
    assert_eq!(shown["revision"], card.revision);

    write(&server.path("card.tsx"), &CARD.replace("</Stack>", ""));
    let shown = viewer.ok("document.preview", show).await;
    assert_eq!(
        shown["diagnostics"][0]["line"].as_u64().map(|l| l > 5),
        Some(true)
    );
    assert_eq!(shown["model"]["layers"], json!([]));
}

#[tokio::test]
async fn reports_reach_everyone_until_the_content_changes() {
    let server = Server::tsx(&[("card.tsx", CARD)]).await;
    let (human, viewer) = (server.client("human").await, server.client("human").await);
    let mut events = human.subscribe().await;
    let card = human.open("card.tsx").await;
    let report = |diagnostics: Value| {
        json!({
            "document": card.id,
            "revision": card.revision,
            "stage": "render",
            "diagnostics": diagnostics,
        })
    };
    let problem = json!([{ "message": "name is undefined", "line": 3 }]);
    // Nothing was wrong before, so this is no news.
    viewer.ok("preview.report", report(json!([]))).await;
    viewer.ok("preview.report", report(problem.clone())).await;
    let heard = events.wait("preview.reported").await;
    assert_eq!(heard["diagnostics"], problem);
    assert_eq!(heard["session"], viewer.session);
    let state = human.ok("state.read", json!({})).await;
    assert_eq!(state["diagnostics"][0], heard);

    viewer.ok("session.close", json!({})).await;
    let heard = events.wait("preview.reported").await;
    assert_eq!(heard["diagnostics"], json!([]));

    human.ok("preview.report", report(problem.clone())).await;
    write(
        &server.path("card.tsx"),
        &CARD.replace("gap={8}", "gap={9}"),
    );
    human.read(&card.id).await;
    let state = human.ok("state.read", json!({})).await;
    assert_eq!(state["diagnostics"], json!([]));
    assert_eq!(
        human.err("preview.report", report(problem)).await,
        "revision_conflict"
    );
}
