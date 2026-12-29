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
    assert_eq!(file["model"]["layers"][0]["fields"][0]["value"], 12.5);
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
    assert!(!code.contains("__nox"));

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
    let ran = async || {
        let shown = json!({ "document": card.id });
        human.ok("document.preview", shown).await["ran"] == true
    };
    assert!(!ran().await);
    // Nothing was wrong before, so this is no news.
    viewer.ok("preview.report", report(json!([]))).await;
    assert!(ran().await);
    viewer.ok("preview.report", report(problem.clone())).await;
    let heard = events.wait("preview.reported").await;
    assert_eq!(heard["diagnostics"], problem);
    assert_eq!(heard["session"], viewer.session);
    assert!(!ran().await);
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

const PAIR: &str = r#"import { Stack, Text } from "@lesomnus/nox";

export default function Pair() {
  return (
    <Stack gap={8}>
      <Stack width={100}>
        <Text>한 🎨</Text>
      </Stack>
      <Text>둘</Text>
    </Stack>
  );
}
"#;

/// Applies the command to a fresh file, saves it, checks the undo, and returns the file and nodes.
async fn once(command: Value) -> (String, Value) {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let human = server.client("human").await;
    let pair = human.open("pair.tsx").await;
    let task = begin(&human, &human, &[&pair]).await;
    let applied = human
        .ok(
            "task.apply",
            json!({ "task": task, "edit": edit(&pair, command) }),
        )
        .await;
    assert_eq!(server.text("pair.tsx"), PAIR);
    human.commit(&task).await;
    let saved = server.text("pair.tsx");
    let file = &applied["files"][0];
    assert_eq!(file["source"], saved);
    let lease = json!({ "document": pair.id, "token": human.acquire(&pair.id).await });
    human.ok("history.undo", json!({ "leases": [lease] })).await;
    assert_eq!(server.text("pair.tsx"), PAIR);
    let nodes = file["nodes"].as_array().unwrap().iter();
    let names = nodes.map(|n| (n["from"].as_str().unwrap().to_owned(), n["to"].clone()));
    (saved, Value::Object(names.collect()))
}

#[tokio::test]
async fn structural_commands_change_the_file_and_tell_where_nodes_went() {
    let (saved, nodes) = once(json!({ "type": "unset", "id": "n0", "name": "gap" })).await;
    assert_eq!(saved, PAIR.replace("<Stack gap={8}>", "<Stack>"));
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": "n1", "n2": "n2", "n3": "n3" })
    );

    let insert = json!({ "type": "insert", "id": "n0", "name": "Text", "index": 1 });
    let (saved, nodes) = once(insert).await;
    let at = |part: &str| saved.find(part).unwrap();
    assert!(at("</Stack>") < at("<Text>Text") && at("<Text>Text") < at("<Text>둘"));
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": "n1", "n2": "n2", "n3": "n4" })
    );

    let (saved, nodes) = once(json!({ "type": "remove", "id": "n1" })).await;
    let inner = "      <Stack width={100}>\n        <Text>한 🎨</Text>\n      </Stack>\n";
    assert_eq!(saved, PAIR.replace(inner, ""));
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": null, "n2": null, "n3": "n1" })
    );

    let (saved, nodes) = once(json!({ "type": "duplicate", "id": "n1" })).await;
    assert_eq!(saved, PAIR.replace(inner, &inner.repeat(2)));
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": "n1", "n2": "n2", "n3": "n5" })
    );

    let (saved, nodes) = once(json!({ "type": "wrap", "id": "n3", "name": "Box" })).await;
    let boxed = "<Box padding=\"md\">\n        <Text>둘</Text>\n      </Box>";
    let wrapped = PAIR
        .replace("Stack, Text }", "Stack, Text, Box }")
        .replace("<Text>둘</Text>", boxed);
    assert_eq!(saved, wrapped);
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": "n1", "n2": "n2", "n3": "n4" })
    );

    let reparent = json!({ "type": "reparent", "id": "n3", "parent": "n1", "index": 0 });
    let (saved, nodes) = once(reparent).await;
    let moved = PAIR.replace("      <Text>둘</Text>\n", "").replace(
        "        <Text>한",
        "        <Text>둘</Text>\n        <Text>한",
    );
    assert_eq!(saved, moved);
    assert_eq!(
        nodes,
        json!({ "n0": "n0", "n1": "n1", "n2": "n3", "n3": "n2" })
    );

    let batch = json!({ "type": "batch", "commands": [
        { "type": "remove", "id": "n1" },
        { "type": "set", "id": "n3", "name": "variant", "value": "muted" },
        { "type": "unset", "id": "n0", "name": "gap" },
    ]});
    let (saved, nodes) = once(batch).await;
    let expected = PAIR
        .replace(inner, "")
        .replace("<Stack gap={8}>", "<Stack>")
        .replace("<Text>둘", "<Text variant=\"muted\">둘");
    assert_eq!(saved, expected);
    assert_eq!(nodes["n3"], "n1");
}

#[tokio::test]
async fn classes_come_and_go_without_the_rest_of_the_list() {
    const PAGE: &str =
        "export default function Page() {\n  return <h1 className=\"a b\">One</h1>;\n}\n";
    let server = Server::tsx(&[("page.tsx", PAGE)]).await;
    let human = server.client("human").await;
    let page = human.open("page.tsx").await;
    let class = |add: Value, remove: Value| json!({ "type": "class", "id": "h0", "add": add, "remove": remove });
    // The task may only `set`, which is what this does.
    let lease = json!({ "document": page.id, "token": human.acquire(&page.id).await });
    let begun = human
        .ok(
            "task.begin",
            json!({
                "summary": "클래스",
                "targets": [{ "document": page.id }],
                "operations": ["set"],
                "leases": [lease.clone()],
            }),
        )
        .await;
    let task = begun["task"]["id"].as_str().unwrap();
    let edits = json!([
        edit(&page, class(json!(["c"]), json!([]))),
        edit(&page, class(json!(["x"]), json!(["a"]))),
    ]);
    human
        .ok("task.batch", json!({ "task": task, "edits": edits }))
        .await;
    human.commit(task).await;
    assert_eq!(server.text("page.tsx"), PAGE.replace("a b", "x b c"));

    // One step back takes both.
    let leases = json!({ "leases": [lease] });
    human.ok("history.undo", leases.clone()).await;
    assert_eq!(server.text("page.tsx"), PAGE);
    human.ok("history.redo", leases).await;
    assert_eq!(server.text("page.tsx"), PAGE.replace("a b", "x b c"));

    // A class that is there already leaves the version as it is.
    let page = human.open("page.tsx").await;
    let same = change(&human, &page, json!([class(json!(["b"]), json!(["gone"]))])).await;
    assert_eq!(same["revision"], page.revision);
    assert_eq!(server.text("page.tsx"), PAGE.replace("a b", "x b c"));
}

#[tokio::test]
async fn a_batch_needs_permission_for_each_of_its_commands() {
    let server = Server::tsx(&[("pair.tsx", PAIR)]).await;
    let human = server.client("human").await;
    let pair = human.open("pair.tsx").await;
    let lease = json!({ "document": pair.id, "token": human.acquire(&pair.id).await });
    let begun = human
        .ok(
            "task.begin",
            json!({
                "summary": "값만",
                "targets": [{ "document": pair.id }],
                "operations": ["set"],
                "leases": [lease],
            }),
        )
        .await;
    let apply =
        |command: Value| json!({ "task": begun["task"]["id"], "edit": edit(&pair, command) });
    let set = json!({ "type": "set", "id": "n0", "name": "gap", "value": 1 });
    let nested = |inner: Value| {
        let inner = json!({ "type": "batch", "commands": [inner] });
        json!({ "type": "batch", "commands": [set, inner] })
    };
    let hidden = nested(json!({ "type": "remove", "id": "n1" }));
    let reply = human.call("task.apply", apply(hidden)).await;
    assert_eq!(reply["error"]["code"], "operation_denied");
    assert_eq!(reply["error"]["details"]["operation"], "remove");
    for malformed in [
        nested(json!({ "type": "undo" })),
        json!({ "type": "batch", "commands": [] }),
        nested(json!({ "type": "remove", "id": "n1", "revision": pair.revision })),
    ] {
        assert_eq!(
            human.err("task.apply", apply(malformed)).await,
            "invalid_request"
        );
    }
    let many = json!({ "type": "batch", "commands": vec![set.clone(); 20_001] });
    assert_eq!(
        human.err("task.apply", apply(many)).await,
        "invalid_request"
    );
    human.ok("task.apply", apply(nested(set.clone()))).await;
}

#[tokio::test]
async fn the_development_server_replaces_the_catalog() {
    let source = r#"import { Card } from "./card";

export default function Page() {
  return <Card title="A" />;
}
"#;
    let catalog = |fields: Value| {
        let mut all: Value = serde_json::from_str(include_str!(
            "../../../../../../../tooling/catalog/catalog.json"
        ))
        .unwrap();
        all["project"] = json!({ "components": [{
            "id": "/card#Card", "name": "Card", "export": "Card", "modules": ["/card"],
            "from": "/card", "container": false, "text": false, "fields": fields,
            "template": "<{tag} />",
        }] });
        all.to_string()
    };
    let dir = workspace(&[("page.tsx", source)]);
    let path = dir.path().join("catalog.json");
    let write = |fields| std::fs::write(&path, catalog(fields)).unwrap();
    write(json!([]));
    let server = Server::tsx_in(dir, |settings| settings.catalog = Some(path.clone())).await;
    let tool = server.client("tool").await;
    let human = server.client("human").await;
    let mut events = human.subscribe().await;
    let options = async || {
        let opened = human
            .ok("document.open", json!({ "path": "page.tsx" }))
            .await;
        opened["document"]["model"]["layers"][0]["fields"][0]["options"].clone()
    };
    assert_eq!(options().await, Value::Null);
    write(json!([{ "name": "title", "kind": "choice", "options": ["A", "B"] }]));
    assert_eq!(human.err("catalog.reload", json!({})).await, "forbidden");
    tool.ok("catalog.reload", json!({})).await;
    events.wait("catalog.changed").await;
    assert_eq!(options().await, json!(["A", "B"]));
    // One that cannot be read changes nothing.
    std::fs::write(&path, "{").unwrap();
    let code = tool.err("catalog.reload", json!({})).await;
    assert_eq!(code, "invalid_request");
    assert_eq!(options().await, json!(["A", "B"]));
}

#[tokio::test]
async fn a_property_from_the_draft_of_another_file_can_be_set() {
    let card = "import { Text } from \"@lesomnus/nox\";\nexport function Card() {\n  return <Text weight=\"bold\">A</Text>;\n}\n";
    let page = "import { Card } from \"./card\";\nexport default function Page() {\n  return <Card />;\n}\n";
    // The page comes before the card, and needs what the card gets.
    let server = Server::tsx(&[("a/page.tsx", page), ("a/card.tsx", card)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (page, card) = (
        human.open("a/page.tsx").await,
        human.open("a/card.tsx").await,
    );
    let task = begin(&human, &ai, &[&page, &card]).await;
    let look = |value: &str| json!({ "type": "set", "id": "x0", "name": "look", "value": value });
    let expose = json!({ "type": "expose", "id": "n0", "name": "weight", "as": "look" });
    let made = ai
        .batch(
            &task,
            json!([edit(&page, look("medium")), edit(&card, expose)]),
        )
        .await;
    let on = |id: &str| made.iter().find(|d| d.id == id).unwrap();
    // The person gets the same choices, and changes the draft by hand.
    let read = human.ok("task.read", json!({ "task": task })).await;
    let files = read["files"].as_array().unwrap();
    let file = files.iter().find(|f| f["path"] == "a/page.tsx").unwrap();
    let field = &file["model"]["layers"][0]["fields"][0];
    assert_eq!(field["like"], "Text.weight");
    assert_eq!(field["value"], "medium");
    assert_eq!(field["default"], "bold");
    let shown = human
        .ok("document.preview", json!({ "document": page.id }))
        .await;
    assert_eq!(
        shown["model"]["layers"][0]["fields"][0]["like"],
        "Text.weight"
    );
    ai.batch(&task, json!([edit(on(&page.id), look("semibold"))]))
        .await;
    let back = ai
        .ok("task.undo", json!({ "task": task, "steps": 1 }))
        .await;
    let layer = &back["files"][0]["model"]["layers"][0];
    assert_eq!(layer["fields"][0]["value"], "medium");
}

#[tokio::test]
async fn something_goes_into_a_component_that_takes_it_only_in_the_draft() {
    let card = "import { Stack, Text } from \"@lesomnus/nox\";\nexport function Card() {\n  return (\n    <Stack>\n      <Text>A</Text>\n    </Stack>\n  );\n}\n";
    let page = "import { Card } from \"./card\";\nexport default function Page() {\n  return <Card />;\n}\n";
    let server = Server::tsx(&[("a/page.tsx", page), ("a/card.tsx", card)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let (page, card) = (
        human.open("a/page.tsx").await,
        human.open("a/card.tsx").await,
    );
    let task = begin(&human, &ai, &[&page, &card]).await;
    let expose = json!({ "type": "expose", "id": "n0", "name": "children", "as": "children" });
    let insert = json!({ "type": "insert", "id": "x0", "name": "Divider", "index": 0 });
    let made = ai
        .batch(&task, json!([edit(&page, insert), edit(&card, expose)]))
        .await;
    let page = made.iter().find(|d| d.id == page.id).unwrap();
    assert!(page.source.contains("<Card>\n"), "{}", page.source);
    assert!(page.source.contains("<Divider />"), "{}", page.source);
}

const PLAIN: &str = "import { Stack, Text } from \"@lesomnus/nox\";\nexport function Card() {\n  return (\n    <Stack>\n      <Text>A</Text>\n    </Stack>\n  );\n}\n";
const USE: &str =
    "import { Card } from \"./card\";\nexport default function Page() {\n  return <Card />;\n}\n";

/// The catalog with what the types said when the files had these versions.
fn typed(card: &Value, read: &[(&str, &str)]) -> String {
    let mut all: Value = serde_json::from_str(include_str!(
        "../../../../../../../tooling/catalog/catalog.json"
    ))
    .unwrap();
    let mut component = json!({
        "id": "/card#Card", "name": "Card", "export": "Card", "modules": ["/card"],
        "from": "/card", "container": false, "text": false, "fields": [],
        "template": "<{tag} />",
    });
    for (name, value) in card.as_object().unwrap() {
        component[name] = value.clone();
    }
    let read: std::collections::BTreeMap<_, _> = read
        .iter()
        .map(|(path, source)| (*path, nox_studio_server::workspace::revision(source)))
        .collect();
    all["project"] = json!({ "components": [component], "read": read });
    all.to_string()
}

async fn typed_server(files: &[(&str, &str)], card: Value, read: &[(&str, &str)]) -> Server {
    let dir = workspace(files);
    let path = dir.path().join("catalog.json");
    std::fs::write(&path, typed(&card, read)).unwrap();
    Server::tsx_in(dir, |settings| settings.catalog = Some(path)).await
}

/// Whether something goes into the card on the page, and its properties.
async fn card_on(client: &crate::support::Client, page: &str) -> (bool, Vec<String>) {
    let opened = client.ok("document.open", json!({ "path": page })).await;
    let layer = opened["document"]["model"]["layers"][0].clone();
    let fields = layer["fields"].as_array().unwrap().iter();
    let names = fields.map(|f| f["name"].as_str().unwrap().to_owned());
    (layer["container"] == true, names.collect())
}

#[tokio::test]
async fn a_saved_edit_tells_at_once_what_a_component_takes() {
    let files = [("page.tsx", USE), ("card.tsx", PLAIN)];
    // The types are those from before, and nobody reads them again.
    let server = typed_server(&files, json!({}), &[("card.tsx", PLAIN)]).await;
    let human = server.client("human").await;
    let card = human.open("card.tsx").await;
    assert_eq!(card_on(&human, "page.tsx").await, (false, vec![]));
    let mut events = human.subscribe().await;
    let look = json!({ "type": "expose", "id": "n1", "name": "weight", "as": "look" });
    let expose = json!({ "type": "expose", "id": "n0", "name": "children", "as": "children" });
    let task = begin(&human, &human, &[&card]).await;
    human
        .batch(&task, json!([edit(&card, look), edit(&card, expose)]))
        .await;
    human.commit(&task).await;
    let told = events.wait("components.changed").await;
    assert_eq!(told["document"], card.id);
    let (takes, fields) = card_on(&human, "page.tsx").await;
    assert!(takes);
    assert_eq!(fields, ["look"]);

    let page = human.open("page.tsx").await;
    let insert = json!({ "type": "insert", "id": "x0", "name": "Divider", "index": 0 });
    let task = begin(&human, &human, &[&page]).await;
    let made = human.batch(&task, json!([edit(&page, insert)])).await;
    assert!(made[0].source.contains("<Card>\n"), "{}", made[0].source);
}

#[tokio::test]
async fn what_a_component_does_not_take_any_more_is_gone_at_once() {
    let before = PLAIN.replace(
        "Card()",
        "Card({ children, tone }: { children?: React.ReactNode; tone?: \"a\" | \"b\"; size?: number })",
    );
    let known = json!({ "container": true, "text": true, "fields": [
        { "name": "tone", "kind": "choice", "options": ["a", "b"] },
        { "name": "size", "kind": "number" },
    ] });
    let read = [("card.tsx", before.as_str())];
    let all = vec!["tone".to_owned(), "size".to_owned()];
    let files = [("page.tsx", USE), ("card.tsx", before.as_str())];
    let server = typed_server(&files, known.clone(), &read).await;
    let human = server.client("human").await;
    assert_eq!(card_on(&human, "page.tsx").await, (true, all.clone()));

    let after = PLAIN.replace("Card()", "Card({ tone }: { tone?: \"a\" | \"b\" | \"c\" })");
    crate::support::write(&server.path("card.tsx"), &after);
    let (takes, fields) = card_on(&human, "page.tsx").await;
    assert!(!takes);
    assert_eq!(fields, ["tone"]);
    let opened = human
        .ok("document.open", json!({ "path": "page.tsx" }))
        .await;
    let options = &opened["document"]["model"]["layers"][0]["fields"][0]["options"];
    assert_eq!(*options, json!(["a", "b", "c"]));

    // The source does not tell what comes from another file, so what is known stays.
    let elsewhere = PLAIN.replace("Card()", "Card(props: CardProps)");
    crate::support::write(&server.path("card.tsx"), &elsewhere);
    assert_eq!(card_on(&human, "page.tsx").await, (true, all));

    // The configuration decides, whatever the source says.
    let mut decided = known;
    decided["decided"] = json!(true);
    let server = typed_server(&files, decided, &read).await;
    let human = server.client("human").await;
    crate::support::write(&server.path("card.tsx"), &after);
    assert!(card_on(&human, "page.tsx").await.0);
}

#[tokio::test]
async fn a_component_that_another_file_passes_on_is_followed() {
    let index = "export * from \"./card\";\n";
    let page = USE.replace("./card", "./parts");
    let card = PLAIN.replace("Card()", "Card({ children }: React.PropsWithChildren)");
    let files = [
        ("page.tsx", page.as_str()),
        ("parts/index.ts", index),
        ("parts/card.tsx", card.as_str()),
    ];
    let read = [("parts/index.ts", index), ("parts/card.tsx", PLAIN)];
    let known = json!({ "id": "/parts#Card", "modules": ["/parts"], "from": "/parts" });
    let server = typed_server(&files, known, &read).await;
    let human = server.client("human").await;
    assert!(card_on(&human, "page.tsx").await.0);
}

#[tokio::test]
async fn a_css_module_is_edited_and_undone_like_a_screen() {
    const CSS: &str = ".card {\n  gap: 4px; /* ink */\n}\n\n.card:hover {\n  gap: 8px;\n}\n";
    let server = Server::tsx(&[("card.module.css", CSS), ("card.scss", CSS)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let refused = human
        .err("document.open", json!({ "path": "card.scss" }))
        .await;
    assert_eq!(refused, "unsupported_file");
    let sheet = human.open("card.module.css").await;
    let gap = |id: &str| {
        json!([edit(
            &sheet,
            json!({ "type": "set", "id": id, "name": "gap", "value": 12 })
        )])
    };
    let run = |edits: Value| json!({ "summary": "gap", "edits": edits });
    assert_eq!(human.err("task.run", run(gap("r1"))).await, "edit_rejected");
    human.ok("task.run", run(gap("r0"))).await;
    let wide = CSS.replace("gap: 4px", "gap: 12px");
    assert_eq!(server.text("card.module.css"), wide);
    let token = human.acquire(&sheet.id).await;
    let leases = json!({ "leases": [{ "document": sheet.id, "token": token }] });
    human.ok("history.undo", leases.clone()).await;
    assert_eq!(server.text("card.module.css"), CSS);

    // An AI session needs the whole file and the permission for the command.
    for (operation, components, reply) in [
        ("insert", None, Some("operation_denied")),
        ("set", Some(["Card"]), Some("out_of_scope")),
        ("set", None, None),
    ] {
        let token = human.acquire(&sheet.id).await;
        let begun = human
            .ok(
                "task.begin",
                json!({
                    "summary": "gap",
                    "actor": ai.session,
                    "targets": [{ "document": sheet.id, "components": components }],
                    "operations": [operation],
                    "leases": [{ "document": sheet.id, "token": token }],
                }),
            )
            .await;
        let task = begun["task"]["id"].clone();
        let batch = json!({ "task": task, "edits": gap("r0") });
        match reply {
            Some(code) => assert_eq!(ai.err("task.batch", batch).await, code),
            None => drop(ai.ok("task.batch", batch).await),
        }
        human.ok("task.rollback", json!({ "task": task })).await;
    }
    assert_eq!(server.text("card.module.css"), CSS);
}

#[tokio::test]
async fn plain_css_is_edited_like_a_css_module() {
    const CSS: &str = "@import \"./base.css\";\n\n/* All cards */\n.card { gap: 4px }\n";
    let server = Server::tsx(&[("page.css", CSS)]).await;
    let human = server.client("human").await;
    let sheet = human.open("page.css").await;
    let edits = json!([edit(
        &sheet,
        json!({ "type": "set", "id": "r0", "name": "gap", "value": 12 })
    )]);
    human
        .ok("task.run", json!({ "summary": "gap", "edits": edits }))
        .await;
    assert_eq!(server.text("page.css"), CSS.replace("4px", "12px"));
}

#[tokio::test]
async fn a_part_of_a_screen_becomes_a_file() {
    let source = "import { Stack, Text } from \"@lesomnus/nox\";
import { star } from \"./star\";

export default function Screen({ title }: { title: string }) {
  return (
    <Stack>
      <Text>{title + star}</Text>
    </Stack>
  );
}
";
    let server = Server::tsx(&[("src/screen.tsx", source)]).await;
    let human = server.client("human").await;
    let screen = human.open("src/screen.tsx").await;
    let mut params = json!({
        "document": screen.id, "revision": screen.revision, "id": "n1", "name": "Heading",
    });
    let made = human.ok("document.extract", params.clone()).await;
    let part = made["source"].as_str().unwrap();
    assert_eq!(
        part,
        "import { Text } from \"@lesomnus/nox\";
import { star } from \"./star\";

export function Heading({ title }: { title: string }) {
  return <Text>{title + star}</Text>;
}
"
    );
    // Nothing is written before somebody creates it.
    assert_eq!(server.text("src/screen.tsx"), source);
    let extract =
        json!([{ "type": "extract", "id": "n1", "name": "Heading", "module": "./heading" }]);
    change(&human, &screen, extract).await;
    assert_eq!(
        server.text("src/screen.tsx"),
        source
            .replace(", Text }", " }")
            .replace("{ star } from \"./star\"", "{ Heading } from \"./heading\"")
            .replace("<Text>{title + star}</Text>", "<Heading title={title} />")
    );
    let code = human.err("document.extract", params.clone()).await;
    assert_eq!(code, "revision_conflict");
    params["revision"] = json!(human.read(&screen.id).await.revision);
    params["id"] = json!("n7");
    let code = human.err("document.extract", params).await;
    assert_eq!(code, "edit_rejected");
}

#[tokio::test]
async fn a_new_file_comes_and_goes_with_the_change_that_needs_it() {
    let source = "import { Stack, Text } from \"@lesomnus/nox\";

export default function Screen() {
  return (
    <Stack>
      <Text>One</Text>
    </Stack>
  );
}
";
    let part = "import { Text } from \"@lesomnus/nox\";

export function Part() {
  return <Text>One</Text>;
}
";
    let server = Server::tsx(&[("src/screen.tsx", source), ("src/other.tsx", source)]).await;
    let human = server.client("human").await;
    let screen = human.open("src/screen.tsx").await;
    let there = || server.path("src/part.tsx").exists();
    let run = |id: &str, revision: &str, path: &str| {
        let edit = json!({
            "document": screen.id, "revision": revision,
            "type": "extract", "id": id, "name": "Part", "module": "./part",
        });
        json!({
            "summary": "Create", "edits": [edit],
            "create": { "path": path, "source": part },
        })
    };
    // An edit that fails leaves nothing behind.
    let wrong = run("n7", &screen.revision, "src/part.tsx");
    assert_eq!(human.err("task.run", wrong).await, "edit_rejected");
    assert!(!there());
    let stale = run("n1", "stale", "src/part.tsx");
    assert_eq!(human.err("task.run", stale).await, "revision_conflict");
    assert!(!there());
    let taken = run("n1", &screen.revision, "src/other.tsx");
    assert_eq!(human.err("task.run", taken).await, "already_exists");
    assert_eq!(server.text("src/screen.tsx"), source);
    let ai = server.client("ai").await;
    let forbidden = run("n1", &screen.revision, "src/part.tsx");
    assert_eq!(ai.err("task.run", forbidden).await, "forbidden");

    let created = run("n1", &screen.revision, "src/part.tsx");
    human.ok("task.run", created).await;
    let after = server.text("src/screen.tsx");
    assert_eq!(server.text("src/part.tsx"), part);
    let lease = async || {
        let token = human.acquire(&screen.id).await;
        json!({ "leases": [{ "document": screen.id, "token": token }] })
    };
    let undone = human.ok("history.undo", lease().await).await;
    assert_eq!(undone["kept"], json!(null));
    assert!(!there());
    assert_eq!(server.text("src/screen.tsx"), source);
    human.ok("history.redo", lease().await).await;
    assert_eq!(server.text("src/part.tsx"), part);
    assert_eq!(server.text("src/screen.tsx"), after);

    // It stays for whoever uses it.
    let other = format!("import {{ Part }} from \"./part\";\n{source}");
    write(&server.path("src/other.tsx"), &other);
    let undone = human.ok("history.undo", lease().await).await;
    assert_eq!(undone["kept"], "src/part.tsx");
    assert!(there());
    human.ok("history.redo", lease().await).await;
    write(&server.path("src/other.tsx"), source);

    // Or if somebody else works on it.
    let file = human.open("src/part.tsx").await;
    let second = server.client("human").await;
    let token = second.acquire(&file.id).await;
    let undone = human.ok("history.undo", lease().await).await;
    assert_eq!(undone["kept"], "src/part.tsx");
    let release = json!({ "leases": [{ "document": file.id, "token": token }] });
    second.ok("lease.release", release).await;
    human.ok("history.redo", lease().await).await;

    // Whoever takes the step may have it open.
    human.acquire(&file.id).await;
    let undone = human.ok("history.undo", lease().await).await;
    assert_eq!(undone["kept"], json!(null));
    assert!(!there());
    human.ok("history.redo", lease().await).await;
    assert_eq!(server.text("src/part.tsx"), part);
}

#[tokio::test]
async fn a_file_of_the_same_name_elsewhere_keeps_nothing() {
    let source = "import { Text } from \"@lesomnus/nox\";
export default () => <main><Text>One</Text></main>;
";
    let elsewhere = "import { Part } from \"./part\";\n";
    let files = [
        ("src/screen.tsx", source),
        ("src/shop/other.tsx", elsewhere),
    ];
    let server = Server::tsx(&files).await;
    let human = server.client("human").await;
    let (screen, _) = create_part(&human, "n0").await;
    let params = json!({ "leases": leases(&human, &[&screen]).await });
    let undone = human.ok("history.undo", params).await;
    assert_eq!(undone["kept"], json!(null));
    assert!(!server.path("src/part.tsx").exists());
}

/// Makes a layer of `src/screen.tsx` a component in `src/part.tsx`.
async fn create_part(human: &Client, id: &str) -> (Document, String) {
    let screen = human.open("src/screen.tsx").await;
    let extract = json!({
        "document": screen.id, "revision": screen.revision, "id": id, "name": "Part",
    });
    let made = human.ok("document.extract", extract).await;
    let source = made["source"].as_str().unwrap().to_owned();
    let command = json!({ "type": "extract", "id": id, "name": "Part", "module": "./part" });
    let params = json!({
        "summary": "Create component Part", "edits": [edit(&screen, command)],
        "create": { "path": "src/part.tsx", "source": source },
    });
    human.ok("task.run", params).await;
    (screen, source)
}

async fn leases(client: &Client, documents: &[&Document]) -> Value {
    let mut all = Vec::new();
    for document in documents {
        let token = client.acquire(&document.id).await;
        all.push(json!({ "document": document.id, "token": token }));
    }
    json!(all)
}

const PRICES: &str = r#"import { Box, Stack, Text } from "@lesomnus/nox";

export default function Screen({ title }: { title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Stack gap={8}>
      <Box padding={4}>
        <Text onClick={() => setOpen(true)}>{title}</Text>
        <Text>Header</Text>
      </Box>
      <Text>Below</Text>
    </Stack>
  );
}
"#;

#[tokio::test]
async fn what_was_changed_in_a_new_component_comes_before_it() {
    let server = Server::tsx(&[("src/screen.tsx", PRICES)]).await;
    let human = server.client("human").await;
    let (screen, made) = create_part(&human, "n1").await;
    let after = server.text("src/screen.tsx");
    let created = &human.ok("state.read", json!({})).await["history"]["entries"][0];
    assert_eq!(created["created"], "src/part.tsx");
    let part = human.open("src/part.tsx").await;
    let set = json!({ "type": "set", "id": "n2", "name": "content", "value": "Better" });
    let params = json!({ "summary": "Change text", "edits": [edit(&part, set)] });
    let text = human.ok("task.run", params).await["entry"].clone();
    let create = created["id"].clone();
    let step = async |entry: &Value, documents: &[&Document]| json!({ "entry": entry, "leases": leases(&human, documents).await });
    let reply = human
        .call("history.undo", step(&create, &[&screen]).await)
        .await;
    assert_eq!(reply["error"]["code"], "history_blocked");
    assert_eq!(reply["error"]["details"]["blockedBy"], text);
    human.ok("history.undo", step(&text, &[&part]).await).await;
    assert_eq!(server.text("src/part.tsx"), made);
    let undone = human
        .ok("history.undo", step(&create, &[&screen]).await)
        .await;
    assert_eq!(undone["kept"], json!(null));
    assert!(!server.path("src/part.tsx").exists());
    assert_eq!(server.text("src/screen.tsx"), PRICES);
    // Forward in the same order, with nothing lost on the way.
    let reply = human.call("history.redo", step(&text, &[]).await).await;
    assert_eq!(reply["error"]["code"], "history_blocked", "{reply}");
    human
        .ok("history.redo", step(&create, &[&screen]).await)
        .await;
    assert_eq!(server.text("src/part.tsx"), made);
    human.ok("history.redo", step(&text, &[&part]).await).await;
    assert_eq!(
        server.text("src/part.tsx"),
        made.replace("Header", "Better")
    );
    assert_eq!(server.text("src/screen.tsx"), after);
}

#[tokio::test]
async fn a_changed_component_goes_back_into_the_screen() {
    let changed = |made: &str| {
        made.replace("{ Box, Text }", "{ Box, Divider, Text }")
            .replace("padding={4}", "padding={12}")
            .replace(
                "      <Text>Header</Text>\n",
                "      <Divider />\n      <Text>Better words</Text>\n",
            )
    };
    let server = Server::tsx(&[("src/screen.tsx", PRICES)]).await;
    let human = server.client("human").await;
    let (screen, made) = create_part(&human, "n1").await;
    let after = server.text("src/screen.tsx");
    let now = changed(&made);
    assert_ne!(now, made);
    write(&server.path("src/part.tsx"), &now);
    let step = async |more: Value| {
        let mut params = json!({ "leases": leases(&human, &[&screen]).await });
        for (name, value) in more.as_object().unwrap() {
            params[name] = value.clone();
        }
        params
    };
    let reply = human.call("history.undo", step(json!({})).await).await;
    let details = &reply["error"]["details"];
    assert_eq!(reply["error"]["code"], "history_conflict", "{reply}");
    assert_eq!(details["created"], "src/part.tsx");
    assert_eq!(details["fits"], true);
    assert_eq!(server.text("src/screen.tsx"), after);

    let back = step(json!({ "changed": "bring_back" })).await;
    let undone = human.ok("history.undo", back).await;
    assert_eq!(undone["kept"], json!(null));
    assert!(!server.path("src/part.tsx").exists());
    let whole = PRICES
        .replace("{ Box, Stack, Text }", "{ Box, Stack, Text, Divider }")
        .replace("padding={4}", "padding={12}")
        .replace(
            "        <Text>Header</Text>\n",
            "        <Divider />\n        <Text>Better words</Text>\n",
        );
    assert_eq!(server.text("src/screen.tsx"), whole);
    // Nothing is lost on the way forward and back either.
    human.ok("history.redo", step(json!({})).await).await;
    assert_eq!(server.text("src/part.tsx"), now);
    assert_eq!(server.text("src/screen.tsx"), after);
    human.ok("history.undo", step(json!({})).await).await;
    assert_eq!(server.text("src/screen.tsx"), whole);
    human.ok("history.redo", step(json!({})).await).await;

    // The screen has no place for a property of the component.
    let own = now.replace("title,", "title, more = 1,");
    assert_ne!(own, now);
    write(&server.path("src/part.tsx"), &own);
    let reply = human.call("history.undo", step(json!({})).await).await;
    assert_eq!(reply["error"]["details"]["fits"], false);
    let back = step(json!({ "changed": "bring_back" })).await;
    assert_eq!(human.err("history.undo", back).await, "history_conflict");
    let keep = step(json!({ "changed": "keep" })).await;
    let undone = human.ok("history.undo", keep).await;
    assert_eq!(undone["kept"], "src/part.tsx");
    assert_eq!(server.text("src/part.tsx"), own);
    assert_eq!(server.text("src/screen.tsx"), whole);
}

#[tokio::test]
async fn a_new_file_goes_also_after_a_restart() {
    let source = "import { Text } from \"@lesomnus/nox\";
export default () => <main><Text>One</Text></main>;
";
    let server = Server::tsx(&[("src/screen.tsx", source)]).await;
    let human = server.client("human").await;
    let screen = human.open("src/screen.tsx").await;
    let edit = json!({
        "document": screen.id, "revision": screen.revision,
        "type": "extract", "id": "n0", "name": "Part", "module": "./part",
    });
    let create = json!({ "path": "src/part.tsx", "source": "one" });
    let params = json!({ "summary": "Create", "edits": [edit], "create": create });
    let made = human.ok("task.run", params).await;
    drop(human);
    let server = server.restart().await;
    let human = server.client("human").await;
    let screen = human.open("src/screen.tsx").await;
    let token = human.acquire(&screen.id).await;
    let leases = json!([{ "document": screen.id, "token": token }]);
    let params = json!({ "entry": made["entry"], "leases": leases });
    human.ok("history.undo", params).await;
    assert!(!server.path("src/part.tsx").exists());
    assert_eq!(server.text("src/screen.tsx"), source);
}

#[tokio::test]
async fn a_component_does_not_go_into_what_it_contains() {
    let outer = r#"import { Stack } from "@lesomnus/nox";
import { Inner } from "./parts";

export function Outer() {
  return (
    <Stack>
      <Inner />
    </Stack>
  );
}
"#;
    let parts = "export { Inner } from \"./inner\";\n";
    let inner = r#"import { Stack } from "@lesomnus/nox";

export function Inner({ more }: { more?: boolean }) {
  return <Stack></Stack>;
}
"#;
    let files = [
        ("outer.tsx", outer),
        ("parts/index.ts", parts),
        ("parts/inner.tsx", inner),
    ];
    let server = Server::tsx(&files).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let document = human.open("parts/inner.tsx").await;
    let import = json!({ "type": "add_import", "module": "../outer", "name": "Outer" });
    let put = |jsx: &str| json!({ "type": "insert_jsx", "id": "n0", "code": jsx });
    let edits = |jsx: &str| json!([edit(&document, import.clone()), edit(&document, put(jsx)),]);
    let run = |jsx: &str| json!({ "summary": "Outer", "edits": edits(jsx) });
    let reply = human.call("task.run", run("<Outer />")).await;
    let refused = &reply["error"];
    assert_eq!(refused["code"], "edit_rejected");
    assert_eq!(refused["details"]["reason"], "circle");
    assert_eq!(
        refused["message"],
        "Outer cannot be inside Inner: Outer contains Inner."
    );
    assert_eq!(server.text("parts/inner.tsx"), inner);

    // The same for a draft of an AI session, unless something ends it.
    let token = human.acquire(&document.id).await;
    let begun = human
        .ok(
            "task.begin",
            json!({
                "summary": "Outer", "actor": ai.session, "operations": ["insert"],
                "code": ["jsx", "logic"], "imports": ["../outer"],
                "targets": [{ "document": document.id }],
                "leases": [{ "document": document.id, "token": token }],
            }),
        )
        .await;
    let task = &begun["task"]["id"];
    let batch = |jsx: &str| json!({ "task": task, "edits": edits(jsx) });
    let code = ai.err("task.batch", batch("<Outer />")).await;
    assert_eq!(code, "edit_rejected");
    ai.ok("task.batch", batch("<Stack>{more && <Outer />}</Stack>"))
        .await;
}

#[tokio::test]
async fn a_person_can_change_thousands_of_layers_in_one_step() {
    let rows = 2_000;
    let source = |padding: &str, rows: usize| {
        let row = format!("      <Box padding={padding} />\n").repeat(rows);
        format!(
            "import {{ Box, Stack }} from \"@lesomnus/nox\";\n\nexport default function Rows() {{\n  return (\n    <Stack gap={{8}}>\n{row}    </Stack>\n  );\n}}\n"
        )
    };
    let before = source("{8}", rows);
    let server = Server::tsx(&[("rows.tsx", &before)]).await;
    let human = server.client("human").await;
    let opened = human
        .ok("document.open", json!({ "path": "rows.tsx" }))
        .await;
    let card = Document::from(&opened["document"]);
    let all = |command: fn(usize) -> Value, count| (1..=count).map(command).collect::<Value>();

    let started = std::time::Instant::now();
    let pad = |i| json!({ "type": "set", "id": format!("n{i}"), "name": "padding", "value": 12 });
    change(&human, &card, all(pad, rows)).await;
    let took = started.elapsed();
    println!("{rows} edits: {took:?}");
    assert!(took.as_secs() < 10, "{took:?}");
    assert_eq!(server.text("rows.tsx"), source("{12}", rows));

    // It is one step of the history.
    let card = human.read(&card.id).await;
    let lease = json!({ "document": card.id, "token": human.acquire(&card.id).await });
    human.ok("history.undo", json!({ "leases": [lease] })).await;
    assert_eq!(server.text("rows.tsx"), before);

    let card = human.read(&card.id).await;
    let remove = |i| json!({ "type": "remove", "id": format!("n{i}") });
    change(&human, &card, all(remove, rows - 3)).await;
    assert_eq!(server.text("rows.tsx"), source("{8}", 3));

    // An agent gets a limit, so that one call stays something that a person can review.
    let ai = server.client("ai").await;
    let card = ai.read(&card.id).await;
    let task = begin(&human, &ai, &[&card]).await;
    let edits: Vec<_> = (0..201).map(|_| edit(&card, pad(1))).collect();
    let refused = ai
        .err("task.batch", json!({ "task": task, "edits": edits }))
        .await;
    assert_eq!(refused, "invalid_request");
}
