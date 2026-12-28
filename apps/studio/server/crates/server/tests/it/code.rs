//! Code edits by AI sessions: what a task lets them change, and when their code may run.

use nox_studio_server::studio::ExecutionPolicy;
use serde_json::{Value, json};

use crate::support::*;

const PROFILE: &str = r#"import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  const name = "박린 🎨";
  return (
    <Stack gap={8}>
      <Text>{name}</Text>
      <Text variant="muted">Designer</Text>
    </Stack>
  );
}

export function Footer() {
  return <Text>footer</Text>;
}
"#;
const PATH: &str = "profile.tsx";

fn follow() -> Value {
    json!([
        { "type": "add_import", "module": "react", "name": "useState" },
        { "type": "add_import", "module": "@lesomnus/nox", "name": "Button" },
        { "type": "add_state", "component": "ProfileCard", "name": "following", "init": "false" },
        {
            "type": "add_function",
            "component": "ProfileCard",
            "code": "const toggleFollow = () => {\n  setFollowing((value) => !value);\n};",
        },
        {
            "type": "insert_jsx",
            "id": "n0",
            "code": "<Button onClick={toggleFollow}>\n  {following ? \"Following\" : \"Follow\"}\n</Button>",
        },
    ])
}

struct Setup {
    server: Server,
    human: Client,
    ai: Client,
    file: Document,
    task: String,
}

/// A task of an AI session. `scope` overrides what it may do.
async fn delegated(policy: ExecutionPolicy, scope: Value) -> Setup {
    let server = Server::tsx_with(
        &[(PATH, PROFILE), ("other.tsx", "export const a = 1;\n")],
        policy,
    )
    .await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let file = human.open(PATH).await;
    let task = delegate(&human, &ai, &file, scope).await;
    Setup {
        server,
        human,
        ai,
        file,
        task,
    }
}

async fn delegate(human: &Client, ai: &Client, file: &Document, scope: Value) -> String {
    let mut params = json!({
        "summary": "Add a follow button",
        "actor": ai.session,
        "targets": [{ "document": file.id, "components": ["ProfileCard"] }],
        "operations": ["set", "insert", "move"],
        "code": ["jsx", "logic"],
        "imports": ["react", "@lesomnus/nox"],
        "leases": [{ "document": file.id, "token": human.acquire(&file.id).await }],
    });
    for (name, value) in scope.as_object().unwrap() {
        params[name] = value.clone();
    }
    let begun = human.ok("task.begin", params).await;
    begun["task"]["id"].as_str().unwrap().to_owned()
}

fn edits(file: &Document, commands: Value) -> Value {
    let commands = commands.as_array().unwrap().iter().map(|command| {
        let mut edit = command.clone();
        edit["document"] = json!(file.id);
        edit["revision"] = json!(file.revision);
        edit
    });
    commands.collect()
}

impl Setup {
    async fn try_batch(&self, file: &Document, commands: Value) -> Value {
        let params = json!({ "task": self.task, "edits": edits(file, commands) });
        self.ai.call("task.batch", params).await
    }

    /// The result, and the document as the next edit has to name it.
    async fn batch(&self, file: &Document, commands: Value) -> (Value, Document) {
        let reply = self.try_batch(file, commands).await;
        assert_eq!(reply["ok"], true, "{reply}");
        let mut draft = reply["result"]["files"][0].clone();
        draft["id"] = draft["document"].clone();
        (reply["result"].clone(), Document::from(&draft))
    }

    async fn refused(&self, commands: Value) -> (String, Value) {
        let reply = self.try_batch(&self.file, commands).await;
        assert_eq!(reply["ok"], false, "{reply}");
        let error = &reply["error"];
        let code = error["code"].as_str().unwrap().to_owned();
        (code, error["details"].clone())
    }

    async fn shown(&self) -> Value {
        let params = json!({ "document": self.file.id });
        self.human.ok("document.preview", params).await
    }

    async fn view(&self) -> Value {
        self.human.task(&self.task).await
    }

    fn answer(&self, step: u64, approve: bool) -> Value {
        json!({ "task": self.task, "step": step, "approve": approve })
    }

    fn step(&self, step: u64) -> Value {
        json!({ "task": self.task, "step": step })
    }
}

#[tokio::test]
async fn one_task_mixes_code_and_design_and_is_summed_up_by_symbol() {
    let it = delegated(ExecutionPolicy::Ask, json!({})).await;
    let mut events = it.human.subscribe().await;
    let (applied, draft) = it.batch(&it.file, follow()).await;
    let summary = &applied["files"][0]["summary"];
    assert_eq!(summary["file"], PATH);
    assert_eq!(
        summary["symbolsChanged"],
        json!([
            { "name": "ProfileCard.following", "change": "added" },
            { "name": "ProfileCard.toggleFollow", "change": "added" },
            { "name": "ProfileCard.jsx", "change": "modified" },
        ])
    );
    let heard = events.wait("task.draft").await;
    assert_eq!(heard["changes"][0]["document"], it.file.id);
    assert_eq!(heard["execution"], "pending");

    // The same transaction goes on with catalog edits, and the summary covers both.
    let gap = json!([{ "type": "set", "id": "n0", "name": "gap", "value": 12 }]);
    let (applied, _) = it.batch(&draft, gap).await;
    let batch = &applied["files"][0]["summary"];
    assert_eq!(batch["importsAdded"], json!([]));
    let total = &applied["task"]["changes"][0];
    assert_eq!(total["importsAdded"].as_array().unwrap().len(), 2);
    assert_eq!(it.server.text(PATH), PROFILE);

    it.ai.ok("task.submit", it.step(2)).await;
    let seen = it.human.ok("task.read", json!({ "task": it.task })).await;
    assert_eq!(seen["files"][0]["baseSource"], PROFILE);
    assert_eq!(
        seen["files"][0]["summary"]["symbolsChanged"],
        total["symbolsChanged"]
    );
    let done = it.human.ok("task.commit", it.step(2)).await;
    assert_eq!(done["task"]["changes"][0], *total);
    let saved = it.server.text(PATH);
    assert!(
        saved.contains("gap={12}") && saved.contains("toggleFollow"),
        "{saved}"
    );
    let state = it.human.ok("state.read", json!({})).await;
    let entry = &state["history"]["entries"][0];
    assert_eq!(entry["by"], json!({ "kind": "ai", "label": "test (2)" }));
    assert_eq!(
        entry["documents"][0]["changes"]["symbolsChanged"],
        total["symbolsChanged"]
    );

    // The whole prompt is one step.
    let token = it.human.acquire(&it.file.id).await;
    let leases = json!({ "leases": [{ "document": it.file.id, "token": token }] });
    it.human.ok("history.undo", leases.clone()).await;
    assert_eq!(it.server.text(PATH), PROFILE);
    it.human.ok("history.redo", leases).await;
    assert_eq!(it.server.text(PATH), saved);
}

#[tokio::test]
async fn a_change_outside_of_the_scope_is_refused_before_anyone_sees_it() {
    let it = delegated(ExecutionPolicy::TrustedSession, json!({})).await;
    let replace = |symbol: &str, code: &str| json!({ "type": "replace_declaration", "symbol": symbol, "code": code });
    let good = json!({ "type": "set", "id": "n0", "name": "gap", "value": 9 });
    let cases = [
        // Another component of the same file.
        (
            replace("Footer", "function Footer() {\n  return null;\n}"),
            "out_of_scope",
            "out_of_scope",
        ),
        (
            json!({ "type": "set", "id": "n3", "name": "content", "value": "x" }),
            "out_of_scope",
            "out_of_scope",
        ),
        // A module nobody allowed, by any way of loading it.
        (
            json!({ "type": "add_const", "component": "ProfileCard", "code": "const x = import(\"node:fs\");" }),
            "import_denied",
            "import_denied",
        ),
        // Code that continues after the place it was given.
        (
            json!({ "type": "insert_jsx", "id": "n0", "code": "<Text /></Stack>); } function Evil() { return (<Stack>" }),
            "edit_rejected",
            "invalid_snippet",
        ),
        (
            json!({ "type": "set_attribute", "id": "n0", "name": "onClick", "code": "a} b={c" }),
            "edit_rejected",
            "invalid_snippet",
        ),
        (
            json!({ "type": "replace_range", "range": "0123456789abcdef.0123456789abcdef", "code": "x" }),
            "edit_rejected",
            "stale_range",
        ),
    ];
    for (bad, code, reason) in cases {
        let (got, details) = it.refused(json!([good, bad])).await;
        assert_eq!(got, code, "{bad}: {details}");
        assert_eq!(details["reason"], reason, "{bad}");
        assert_eq!(details["index"], 1, "{bad}");
    }
    let axios =
        json!({ "type": "add_import", "module": "axios", "name": "default", "alias": "axios" });
    let (code, details) = it.refused(json!([good, axios])).await;
    assert_eq!(
        (code.as_str(), &details["index"]),
        ("import_denied", &json!(1))
    );
    let view = it.view().await;
    assert_eq!((&view["step"], &view["drafts"]), (&json!(0), &json!([])));
    assert_eq!(it.shown().await["source"], PROFILE);
}

#[tokio::test]
async fn permissions_of_design_and_code_do_not_stand_in_for_each_other() {
    let only_set = json!({ "operations": ["set"], "code": [], "imports": [] });
    let it = delegated(ExecutionPolicy::Ask, only_set).await;
    let set = json!({ "type": "set", "id": "n0", "name": "gap", "value": 9 });
    let attribute = json!({ "type": "set_attribute", "id": "n0", "name": "gap", "code": "9" });
    for bad in [
        attribute.clone(),
        json!({ "type": "remove", "id": "n1" }),
        json!({ "type": "replace_body", "symbol": "ProfileCard", "code": "{ return null; }" }),
    ] {
        assert_eq!(it.refused(json!([bad])).await.0, "operation_denied");
    }
    it.batch(&it.file, json!([set])).await;

    // Logic without JSX: the engine tells what a replaced body really changed, and a design
    // command in the same batch does not lend its permission for JSX.
    let logic = json!({ "code": ["logic"] });
    let it = delegated(ExecutionPolicy::Ask, logic).await;
    let body = |jsx: &str| {
        let code = format!("{{\n  const name = \"x\";\n  return (\n    {jsx}\n  );\n}}");
        json!({ "type": "replace_body", "symbol": "ProfileCard", "code": code })
    };
    let other = body("<Stack gap={1} />");
    assert_eq!(it.refused(json!([other])).await.0, "operation_denied");
    assert_eq!(it.refused(json!([other, set])).await.0, "operation_denied");
    assert_eq!(it.refused(json!([attribute])).await.0, "operation_denied");
    let same = body(
        "<Stack gap={8}>\n      <Text>{name}</Text>\n      <Text variant=\"muted\">Designer</Text>\n    </Stack>",
    );
    it.batch(&it.file, json!([same])).await;
}

#[tokio::test]
async fn a_batch_inside_of_a_mixed_batch_needs_its_own_permissions() {
    let it = delegated(ExecutionPolicy::TrustedSession, json!({})).await;
    let import = json!({ "type": "add_import", "module": "react", "name": "useState" });
    let inner = |last: Value| {
        let set = json!({ "type": "set", "id": "n0", "name": "gap", "value": 9 });
        json!({ "type": "batch", "commands": [set, last] })
    };
    let state =
        json!({ "type": "add_state", "component": "ProfileCard", "name": "open", "init": "false" });
    let remove = inner(json!({ "type": "remove", "id": "n2" }));
    let (code, details) = it.refused(json!([import, state, remove])).await;
    assert_eq!(
        (code.as_str(), &details["index"]),
        ("operation_denied", &json!(2))
    );
    let footer = inner(json!({ "type": "set", "id": "n3", "name": "content", "value": "x" }));
    assert_eq!(
        it.refused(json!([import, state, footer])).await.0,
        "out_of_scope"
    );
    assert_eq!(it.shown().await["source"], PROFILE);

    let insert = inner(json!({ "type": "insert", "id": "n0", "name": "Button" }));
    it.batch(&it.file, json!([import, state, insert])).await;
    let shown = it.shown().await["source"].as_str().unwrap().to_owned();
    for part in ["gap={9}", "<Button", "[open, setOpen]"] {
        assert!(shown.contains(part), "{part}: {shown}");
    }
}

#[tokio::test]
async fn targets_can_be_a_handler_or_the_jsx_of_a_component() {
    let (server, human, ai) = {
        let source = PROFILE.replace("박린 🎨\";", "박린 🎨\";\n  const save = () => {};");
        let server = Server::tsx(&[(PATH, &source)]).await;
        let (human, ai) = (server.client("human").await, server.client("ai").await);
        (server, human, ai)
    };
    let file = human.open(PATH).await;
    let targets = json!([{
        "document": file.id, "functions": ["ProfileCard.save"], "jsx": ["Footer"],
    }]);
    let task = delegate(&human, &ai, &file, json!({ "targets": targets })).await;
    let view = human.task(&task).await;
    assert_eq!(view["targets"][0]["components"], json!([]));
    assert_eq!(view["targets"][0]["functions"], json!(["ProfileCard.save"]));
    let it = Setup {
        server,
        human,
        ai,
        file,
        task,
    };
    let params = json!({ "document": it.file.id, "task": it.task });
    let ranges = it.ai.ok("document.ranges", params.clone()).await;
    let found: Vec<_> = ranges["ranges"].as_array().unwrap().iter().collect();
    assert!(found.iter().all(|r| {
        let symbol = r["symbol"].as_str().unwrap();
        r["kind"] == "import" || symbol == "ProfileCard.save" || symbol.starts_with("Footer")
    }));
    let body = found.iter().find(|r| r["kind"] == "body").unwrap();
    assert_eq!(body["text"], "{}");
    let range = json!([{ "type": "replace_range", "range": body["id"], "code": "{ return 1; }" }]);
    let (_, draft) = it.batch(&it.file, range.clone()).await;
    // The handle was issued for a text that is gone.
    let reply = it.try_batch(&draft, range).await;
    assert_eq!(reply["error"]["details"]["reason"], "stale_range");
    let text = json!({ "type": "insert_jsx", "id": "n0", "code": "<b />" });
    assert_eq!(
        it.try_batch(&draft, json!([text])).await["error"]["code"],
        "out_of_scope"
    );

    // The outline is that of the draft, and only for the sessions of the task.
    let outline = it.ai.ok("document.outline", params.clone()).await;
    assert_eq!(outline["outline"]["revision"], draft.revision);
    let stranger = it.server.client("ai").await;
    assert_eq!(
        stranger.err("document.outline", params.clone()).await,
        "forbidden"
    );
    assert_eq!(stranger.err("document.ranges", params).await, "forbidden");
    let saved = json!({ "document": it.file.id });
    let outline = stranger.ok("document.outline", saved).await;
    assert_eq!(outline["outline"]["revision"], it.file.revision);
}

#[tokio::test]
async fn a_dry_run_tells_the_result_and_changes_nothing() {
    let it = delegated(ExecutionPolicy::Ask, json!({})).await;
    let params = json!({ "task": it.task, "edits": edits(&it.file, follow()), "dryRun": true });
    let checked = it.ai.ok("task.batch", params).await;
    assert_eq!(checked["applied"], false);
    assert_eq!(checked["files"][0]["summary"]["jsxNodesChanged"], 1);
    assert_eq!(checked["task"]["step"], 0);
    assert_eq!(it.view().await["execution"], "not_needed");
    it.batch(&it.file, follow()).await;
}

#[tokio::test]
async fn code_of_an_ai_session_runs_only_after_the_approver_said_yes() {
    let it = delegated(ExecutionPolicy::Ask, json!({})).await;
    let mut events = it.human.subscribe().await;
    // Design edits show at once.
    let gap = |value: u32| json!([{ "type": "set", "id": "n0", "name": "gap", "value": value }]);
    let (_, draft) = it.batch(&it.file, gap(12)).await;
    let before = it.shown().await;
    assert_eq!(
        (&before["revision"], &before["withheld"]),
        (&json!(draft.revision), &Value::Null)
    );

    let (_, coded) = it.batch(&draft, follow()).await;
    let shown = it.shown().await;
    assert_eq!(shown["source"], before["source"]);
    assert!(!shown["code"].as_str().unwrap().contains("toggleFollow"));
    assert_eq!(
        shown["withheld"],
        json!({ "revision": coded.revision, "execution": "pending" })
    );
    // A design edit on top does not let the code through.
    let (_, coded) = it.batch(&coded, gap(16)).await;
    assert_eq!(it.shown().await["source"], before["source"]);
    let view = it.view().await;
    assert_eq!(view["drafts"][0]["preview"]["revision"], before["revision"]);
    assert_eq!(view["drafts"][0]["revision"], coded.revision);

    // The AI can neither answer itself nor save around the question.
    assert_eq!(
        it.ai
            .err("task.execution.resolve", it.answer(3, true))
            .await,
        "forbidden"
    );
    it.ai.preview(&it.task).await;
    assert_eq!(
        it.ai.err("task.commit", it.step(3)).await,
        "execution_pending"
    );
    // The answer is about what the approver saw.
    assert_eq!(
        it.human
            .err("task.execution.resolve", it.answer(2, true))
            .await,
        "execution_not_pending"
    );

    it.human
        .ok("task.execution.resolve", it.answer(3, false))
        .await;
    assert_eq!(it.view().await["execution"], "denied");
    assert_eq!(it.shown().await["withheld"]["execution"], "denied");
    assert_eq!(
        it.ai.err("task.commit", it.step(3)).await,
        "execution_denied"
    );

    // New code is a new question.
    let rename =
        json!([{ "type": "add_const", "component": "ProfileCard", "code": "const a = 1;" }]);
    let (_, coded) = it.batch(&coded, rename).await;
    assert_eq!(it.view().await["execution"], "pending");
    it.human
        .ok("task.execution.resolve", it.answer(4, true))
        .await;
    loop {
        let heard = events.wait("task.draft").await;
        if heard["execution"] == "approved" {
            assert_eq!(heard["drafts"][0]["preview"], Value::Null);
            break;
        }
    }
    let shown = it.shown().await;
    assert_eq!(
        (&shown["revision"], &shown["withheld"]),
        (&json!(coded.revision), &Value::Null)
    );

    // Design edits go on showing. More code asks again, and the last approved version stays.
    let (_, designed) = it.batch(&coded, gap(20)).await;
    assert_eq!(it.shown().await["revision"], designed.revision);
    let more = json!([{ "type": "add_const", "component": "ProfileCard", "code": "const b = 2;" }]);
    it.batch(&designed, more).await;
    let shown = it.shown().await;
    assert_eq!(shown["revision"], designed.revision);
    assert_eq!(shown["withheld"]["execution"], "pending");
    it.human
        .ok("task.execution.resolve", it.answer(6, true))
        .await;
    it.ai.commit(&it.task).await;
    assert!(it.server.text(PATH).contains("const b = 2;"));
    assert_eq!(
        it.human.owner(&it.file).await,
        Some(it.human.session.clone())
    );
}

#[tokio::test]
async fn taking_a_step_back_runs_no_code_that_nobody_allowed() {
    let more = json!({ "request": "All of it", "context": "What was found" });
    let it = delegated(ExecutionPolicy::Ask, more).await;
    assert_eq!(it.view().await["request"], "All of it");
    assert_eq!(it.view().await["context"], "What was found");
    let gap = |value: u32| json!([{ "type": "set", "id": "n0", "name": "gap", "value": value }]);
    let (_, coded) = it.batch(&it.file, follow()).await;
    let (_, _) = it.batch(&coded, gap(16)).await;
    let approve = it.answer(2, true);
    it.human.ok("task.execution.resolve", approve).await;
    let allowed = it.shown().await;
    assert_eq!(allowed["withheld"], Value::Null);

    // It is another version than the one that was allowed.
    let undo = json!({ "task": it.task, "steps": 1 });
    let done = it.ai.ok("task.undo", undo.clone()).await;
    assert_eq!(done["files"][0]["revision"], coded.revision);
    assert_eq!(done["task"]["execution"], "pending");
    assert_eq!(it.shown().await["source"], allowed["source"]);
    // And without any code there is nothing to ask.
    let done = it.ai.ok("task.undo", undo).await;
    assert_eq!(done["files"][0]["source"], it.file.source);
    assert_eq!(done["task"]["execution"], "not_needed");
    assert_eq!(it.shown().await["withheld"], Value::Null);
}

#[tokio::test]
async fn the_policy_decides_whether_anyone_is_asked() {
    let it = delegated(ExecutionPolicy::TrustedSession, json!({})).await;
    let (_, draft) = it.batch(&it.file, follow()).await;
    assert_eq!(it.view().await["execution"], "approved");
    assert_eq!(it.shown().await["revision"], draft.revision);
    it.ai.commit(&it.task).await;

    let it = delegated(ExecutionPolicy::Never, json!({})).await;
    it.batch(&it.file, follow()).await;
    let state = it.human.ok("state.read", json!({})).await;
    assert_eq!(state["policy"], json!({ "execution": "never" }));
    assert_eq!(
        it.human
            .err("task.execution.resolve", it.answer(1, true))
            .await,
        "execution_denied"
    );
    it.ai.preview(&it.task).await;
    assert_eq!(
        it.ai.err("task.commit", it.step(1)).await,
        "execution_pending"
    );
    assert_eq!(it.shown().await["source"], PROFILE);
    // Only the person who began the task can turn the draft into product code.
    assert_eq!(
        it.human.err("task.commit", it.step(1)).await,
        "not_previewed"
    );
    it.ai.ok("task.submit", it.step(1)).await;
    it.human.ok("task.commit", it.step(1)).await;
    assert!(it.server.text(PATH).contains("toggleFollow"));

    // Code of a person needs no permission to run.
    let it = delegated(ExecutionPolicy::Never, json!({})).await;
    it.ai.ok("task.rollback", json!({ "task": it.task })).await;
    let token = it.human.acquire(&it.file.id).await;
    let begun = it
        .human
        .ok(
            "task.begin",
            json!({
                "summary": "own",
                "targets": [{ "document": it.file.id }],
                "code": ["logic"],
                "leases": [{ "document": it.file.id, "token": token }],
            }),
        )
        .await;
    let own = json!([{ "type": "add_const", "component": "ProfileCard", "code": "const a = 1;" }]);
    let params = json!({ "task": begun["task"]["id"], "edits": edits(&it.file, own) });
    let applied = it.human.ok("task.batch", params).await;
    assert_eq!(applied["task"]["execution"], "not_needed");
    assert!(
        it.shown().await["source"]
            .as_str()
            .unwrap()
            .contains("const a")
    );
}

#[tokio::test]
async fn a_submitted_task_waits_for_its_approver_even_if_the_ai_is_gone() {
    let it = delegated(ExecutionPolicy::Ask, json!({ "review": true })).await;
    let _connected = it.human.subscribe().await;
    assert_eq!(
        it.ai.err("task.submit", it.step(0)).await,
        "invalid_request"
    );
    let gap = json!([{ "type": "set", "id": "n0", "name": "gap", "value": 12 }]);
    let (_, draft) = it.batch(&it.file, gap).await;
    // A reviewed task is the approver's to commit, also without any code.
    it.ai.preview(&it.task).await;
    assert_eq!(
        it.ai.err("task.commit", it.step(1)).await,
        "review_required"
    );
    assert_eq!(
        it.human.err("task.commit", it.step(1)).await,
        "not_previewed"
    );
    let note = json!({ "task": it.task, "step": 1, "note": "Wider gap" });
    it.ai.ok("task.submit", note).await;
    assert_eq!(it.view().await["note"], "Wider gap");

    // Going on after a remark takes the task back.
    it.server.clock.advance(200_000);
    let more = json!([{ "type": "set", "id": "n0", "name": "gap", "value": 14 }]);
    it.batch(&draft, more).await;
    assert_eq!(it.view().await["state"], "editing");
    assert_eq!(
        it.human.err("task.commit", it.step(1)).await,
        "not_previewed"
    );
    it.server.clock.advance(30_000);
    it.ai.ok("task.submit", it.step(2)).await;

    it.ai.ok("session.close", json!({})).await;
    it.server.clock.advance(1_000_000);
    assert_eq!(it.view().await["state"], "submitted");
    it.human.ok("task.commit", it.step(2)).await;
    assert!(it.server.text(PATH).contains("gap={14}"));
    assert_eq!(
        it.human.owner(&it.file).await,
        Some(it.human.session.clone())
    );

    // Without its approver it waits for another window to take it over.
    let it = delegated(ExecutionPolicy::Ask, json!({})).await;
    it.batch(&it.file, follow()).await;
    it.ai.ok("task.submit", it.step(1)).await;
    it.human.ok("session.close", json!({})).await;
    assert_eq!(it.ai.task(&it.task).await["state"], "submitted");
    assert_eq!(it.ai.owner(&it.file).await, Some(it.ai.session.clone()));
}

#[tokio::test]
async fn the_approver_edits_a_submitted_draft_by_hand() {
    // The scope of the AI session does not bind the person.
    let it = delegated(
        ExecutionPolicy::Ask,
        json!({ "review": true, "operations": ["set"], "code": [] }),
    )
    .await;
    let set = |name: &str, value: Value| json!([{ "type": "set", "id": "n0", "name": name, "value": value }]);
    let (_, draft) = it.batch(&it.file, set("gap", json!(12))).await;
    let amend = |file: &Document, commands: Value, gesture: Value| {
        json!({
            "task": it.task,
            "summary": "By hand",
            "edits": edits(file, commands),
            "gesture": gesture,
        })
    };
    let hand = amend(&draft, set("padding", json!(3)), Value::Null);
    assert_eq!(
        it.human.err("task.amend", hand.clone()).await,
        "document_busy"
    );
    it.ai.ok("task.submit", it.step(1)).await;
    assert_eq!(it.ai.err("task.amend", hand.clone()).await, "forbidden");
    let stale = amend(&it.file, set("padding", json!(3)), Value::Null);
    assert_eq!(it.human.err("task.amend", stale).await, "revision_conflict");

    let done = it.human.ok("task.amend", hand).await;
    assert_eq!(done["task"]["state"], "submitted");
    assert_eq!(done["task"]["byHand"]["done"], json!(["By hand"]));
    let first = Document {
        id: draft.id.clone(),
        revision: done["files"][0]["revision"].as_str().unwrap().to_owned(),
        ..draft.clone()
    };
    // The positions of a drag are one step, and are all made for the version before it.
    for value in [20, 21, 22] {
        let drag = amend(&first, set("gap", json!(value)), json!("g1"));
        it.human.ok("task.amend", drag).await;
    }
    let shown = it.shown().await["source"].as_str().unwrap().to_owned();
    assert!(shown.contains("gap={22}") && shown.contains("padding={3}"));
    assert_eq!(
        it.view().await["byHand"]["done"].as_array().unwrap().len(),
        2
    );
    // The answer to an earlier step does not save what nobody has seen.
    assert_eq!(
        it.human.err("task.commit", it.step(1)).await,
        "not_previewed"
    );

    let task = json!({ "task": it.task });
    it.human.ok("task.amend.undo", task.clone()).await;
    assert_eq!(it.shown().await["revision"], first.revision);
    // Another drag that is cancelled leaves everything as it was, also what can be redone.
    let drag = amend(&first, set("gap", json!(40)), json!("g2"));
    it.human.ok("task.amend", drag).await;
    let cancel = json!({ "task": it.task, "gesture": "g2" });
    it.human.ok("task.amend.undo", cancel.clone()).await;
    it.human.ok("task.amend.undo", cancel).await;
    assert_eq!(it.shown().await["revision"], first.revision);
    it.human.ok("task.amend.redo", task.clone()).await;
    assert_eq!(it.shown().await["source"], shown);

    // The AI session goes on from there, and the steps are part of the draft then.
    let current = Document {
        revision: it.shown().await["revision"].as_str().unwrap().to_owned(),
        ..draft.clone()
    };
    it.batch(&current, set("gap", json!(30))).await;
    assert_eq!(
        it.view().await["byHand"],
        json!({ "done": [], "undone": [] })
    );
    let step = it.view().await["step"].as_u64().unwrap();
    it.ai.ok("task.submit", it.step(step)).await;
    it.human.ok("task.commit", it.step(step)).await;
    let saved = it.server.text(PATH);
    assert!(saved.contains("gap={30}") && saved.contains("padding={3}"));
    let state = it.human.ok("state.read", json!({})).await;
    assert_eq!(state["history"]["entries"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn a_draft_with_code_that_may_not_run_is_not_edited_by_hand() {
    let it = delegated(ExecutionPolicy::Ask, json!({ "review": true })).await;
    let (_, draft) = it.batch(&it.file, follow()).await;
    it.ai.ok("task.submit", it.step(1)).await;
    let gap = json!([{ "type": "set", "id": "n0", "name": "gap", "value": 9 }]);
    let hand = json!({ "task": it.task, "summary": "Gap", "edits": edits(&draft, gap) });
    assert_eq!(
        it.human.err("task.amend", hand.clone()).await,
        "execution_pending"
    );
    it.human
        .ok("task.execution.resolve", it.answer(1, false))
        .await;
    assert_eq!(
        it.human.err("task.amend", hand.clone()).await,
        "execution_denied"
    );
    it.human
        .ok("task.execution.resolve", it.answer(1, true))
        .await;
    it.human.ok("task.amend", hand).await;
    assert_eq!(it.view().await["execution"], "approved");
    it.human
        .ok("task.rollback", json!({ "task": it.task }))
        .await;
    assert_eq!(it.server.text(PATH), PROFILE);
}

#[tokio::test]
async fn a_wider_scope_can_come_with_the_lease_of_the_new_file() {
    let it = delegated(
        ExecutionPolicy::Ask,
        json!({ "code": ["jsx"], "imports": [] }),
    )
    .await;
    let other = it.ai.open("other.tsx").await;
    let state = json!([{ "type": "add_state", "component": "ProfileCard", "name": "a" }]);
    let use_state = json!([{ "type": "add_import", "module": "react", "name": "useState" }]);
    let value = json!([{ "type": "replace_declaration", "symbol": "a", "code": "const a = 2;" }]);
    let ask = json!({
        "task": it.task,
        "targets": [{ "document": other.id }],
        "code": ["logic"],
        "imports": ["react"],
        "reason": "The button needs state",
    });
    let asked = it.ai.ok("task.expand", ask.clone()).await;
    let expansion = &asked["task"]["expansion"];
    assert_eq!(expansion["code"], json!(["logic"]));
    assert_eq!(expansion["imports"], json!(["react"]));
    let answer =
        |id: &Value, approve: bool| json!({ "task": it.task, "expansion": id, "approve": approve });
    it.human
        .ok("task.resolve", answer(&expansion["id"], false))
        .await;
    assert_eq!(it.refused(state.clone()).await.0, "operation_denied");
    assert_eq!(it.refused(use_state.clone()).await.0, "import_denied");
    assert_eq!(
        it.try_batch(&other, value.clone()).await["error"]["code"],
        "out_of_scope"
    );

    let mut ask = ask;
    ask["reason"] = json!("Nothing works without it");
    let asked = it.ai.ok("task.expand", ask).await;
    let mut yes = answer(&asked["task"]["expansion"]["id"], true);
    let token = it.human.acquire(&other.id).await;
    let stray = json!([{ "document": it.file.id, "token": 1 }]);
    yes["leases"] = stray;
    assert_eq!(
        it.human.err("task.resolve", yes.clone()).await,
        "invalid_request"
    );
    yes["leases"] = json!([{ "document": other.id, "token": token }]);
    let resolved = it.human.ok("task.resolve", yes).await;
    assert_eq!(resolved["task"]["attached"].as_array().unwrap().len(), 2);
    let (_, draft) = it.batch(&it.file, use_state).await;
    it.batch(&draft, state).await;
    it.batch(&other, value).await;
    it.ai.ok("task.submit", it.step(3)).await;
    it.human.ok("task.commit", it.step(3)).await;
    assert_eq!(it.server.text("other.tsx"), "export const a = 2;\n");
    assert_eq!(it.human.owner(&other).await, Some(it.human.session.clone()));
}

#[tokio::test]
async fn a_page_tells_what_applies_under_a_condition() {
    let server = Server::tsx(&[(PATH, PROFILE)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let file = human.open(PATH).await;
    let asked = json!({ "document": file.id });
    let known = ai.ok("conditions.read", asked.clone()).await;
    assert_eq!(known["conditions"], Value::Null);
    let nodes = json!({ "n0": { "padding": ["32px from 768px up, by md:p-8"] } });
    let told = json!({ "document": file.id, "revision": file.revision, "nodes": nodes });
    let refused = ai.err("conditions.publish", told.clone()).await;
    assert_eq!(refused, "forbidden");
    human.ok("conditions.publish", told).await;
    let known = ai.ok("conditions.read", asked).await;
    assert_eq!(
        known["conditions"],
        json!({ "revision": file.revision, "nodes": nodes })
    );
}

#[tokio::test]
async fn a_selection_names_the_component_and_the_place() {
    let server = Server::tsx(&[(PATH, PROFILE)]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let mut events = ai.subscribe().await;
    let file = human.open(PATH).await;
    let select = |node: &str| json!({ "selection": { "document": file.id, "revision": file.revision, "node": node } });
    assert_eq!(ai.err("selection.publish", select("n1")).await, "forbidden");
    human.ok("selection.publish", select("n1")).await;
    let heard = events.wait("selection.changed").await;
    let selection = &heard["selection"];
    assert_eq!(selection["component"], "ProfileCard");
    assert_eq!(
        (&selection["name"], &selection["line"]),
        (&json!("Text"), &json!(7))
    );
    let at = |name: &str| usize::try_from(selection["range"][name].as_u64().unwrap()).unwrap();
    assert_eq!(&PROFILE[at("start")..at("end")], "<Text>{name}</Text>");
    let state = ai.ok("state.read", json!({})).await;
    assert_eq!(state["selections"][0], heard);
    assert_eq!(
        human.err("selection.publish", select("n99")).await,
        "invalid_request"
    );
    let mut both = select("n1");
    both["selection"]["others"] = json!(["n0", "n2"]);
    let shown = human.ok("selection.publish", both).await;
    let others = shown["selection"]["others"].as_array().unwrap();
    let nodes: Vec<_> = others.iter().map(|o| (&o["node"], &o["name"])).collect();
    assert_eq!(
        nodes,
        [
            (&json!("n0"), &json!("Stack")),
            (&json!("n2"), &json!("Text"))
        ]
    );
    let mut lost = select("n1");
    lost["selection"]["others"] = json!(["n99"]);
    assert_eq!(
        human.err("selection.publish", lost).await,
        "invalid_request"
    );
    events.wait("selection.changed").await;
    let mut old = select("n1");
    old["selection"]["revision"] = json!("old");
    assert_eq!(
        human.err("selection.publish", old).await,
        "revision_conflict"
    );
    human
        .ok("selection.publish", json!({ "selection": null }))
        .await;
    assert_eq!(
        events.wait("selection.changed").await["selection"],
        Value::Null
    );
    human.ok("selection.publish", select("n0")).await;
    human.ok("session.close", json!({})).await;
    let state = ai.ok("state.read", json!({})).await;
    assert_eq!(state["selections"], json!([]));
}

#[tokio::test]
async fn an_agent_gets_a_picture_from_the_browser_of_its_approver() {
    let it = delegated(ExecutionPolicy::Ask, json!({})).await;
    let mut events = it.human.subscribe().await;
    let ask = json!({ "task": it.task, "document": it.file.id, "node": "n1", "width": 320 });
    assert_eq!(
        it.human.err("capture.request", ask.clone()).await,
        "forbidden"
    );
    let mut narrow = ask.clone();
    narrow["width"] = json!(10);
    assert_eq!(
        it.ai.err("capture.request", narrow).await,
        "invalid_request"
    );
    let capture = it.ai.ok("capture.request", ask.clone()).await;
    let heard = events.wait("capture.requested").await;
    assert_eq!(heard["capture"], capture["capture"]);
    assert_eq!(heard["session"], json!(it.human.session));
    assert_eq!(
        (&heard["node"], &heard["width"]),
        (&json!("n1"), &json!(320))
    );
    let waiting = it.ai.ok("capture.read", capture.clone()).await;
    assert_eq!(waiting["state"], "waiting");

    let picture = |data: &str| {
        json!({
            "capture": capture["capture"],
            "picture": { "data": data, "width": 2, "height": 1, "revision": it.file.revision, "frame": 320, "cut": false },
        })
    };
    // Nobody else answers for the person, and it has to be a picture.
    let good = picture("iVBORw0KGgoAAAA=");
    assert_eq!(
        it.ai.err("capture.resolve", good.clone()).await,
        "invalid_request"
    );
    for bad in ["PHN2Zz4=", "iVBORw0KGgo\"<", ""] {
        assert_eq!(
            it.human.err("capture.resolve", picture(bad)).await,
            "invalid_request"
        );
    }
    let mut lagging = good;
    lagging["picture"]["outdated"] = json!(vec!["x.tsx"; 51]);
    assert_eq!(
        it.human.err("capture.resolve", lagging.clone()).await,
        "invalid_request"
    );
    lagging["picture"]["outdated"] = json!(["x.tsx"]);
    lagging["picture"]["past"] = json!(["n4"]);
    it.human.ok("capture.resolve", lagging).await;
    assert_eq!(
        it.human.err("capture.read", capture.clone()).await,
        "invalid_request"
    );
    let done = it.ai.ok("capture.read", capture.clone()).await;
    assert_eq!(done["state"], "done");
    assert_eq!(done["picture"]["data"], "iVBORw0KGgoAAAA=");
    assert_eq!(done["picture"]["outdated"], json!(["x.tsx"]));
    assert_eq!(done["picture"]["past"], json!(["n4"]));
    assert!(done["picture"].get("unstyled").is_none());
    // It is kept for one answer only.
    assert_eq!(it.ai.err("capture.read", capture).await, "invalid_request");

    let capture = it.ai.ok("capture.request", ask.clone()).await;
    let mut failed = capture.clone();
    failed["problem"] = json!("Another screen is open.");
    it.human.ok("capture.resolve", failed).await;
    let failed = it.ai.ok("capture.read", capture).await;
    assert_eq!(failed["problem"], "Another screen is open.");

    // The problems of the layout alone, without a picture.
    let mut layout = ask.clone();
    layout["layout"] = json!(true);
    let capture = it.ai.ok("capture.request", layout).await;
    let mut found = capture.clone();
    found["layout"] =
        json!({ "revision": it.file.revision, "frame": 480, "broken": vec!["n1"; 51] });
    assert_eq!(
        it.human.err("capture.resolve", found.clone()).await,
        "invalid_request"
    );
    found["layout"]["broken"] = json!(["n1"]);
    it.human.ok("capture.resolve", found.clone()).await;
    let done = it.ai.ok("capture.read", capture).await;
    assert_eq!(done, json!({ "state": "done", "layout": found["layout"] }));

    it.ai.ok("task.rollback", json!({ "task": it.task })).await;
    assert_eq!(it.ai.err("capture.request", ask).await, "task_closed");
}
