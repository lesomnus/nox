//! Code that talks to somebody does not run, and is not saved, before a person agreed to that by
//! name. No client can skip it.

use nox_studio_server::studio::{ExecutionPolicy, Settings};
use serde_json::{Value, json};

use crate::support::*;

const PATH: &str = "profile.tsx";
const PROFILE: &str = r#"import { Image, Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  return (
    <Stack gap={8}>
      <Text>Name</Text>
      <Image src="/me.png" alt="Me" />
    </Stack>
  );
}
"#;

struct Setup {
    server: Server,
    human: Client,
    ai: Client,
    file: Document,
    task: String,
}

async fn begin(policy: ExecutionPolicy) -> Setup {
    let package = json!({ "dependencies": { "@lesomnus/nox": "1", "react": "19" } }).to_string();
    let files = [(PATH, PROFILE), ("package.json", package.as_str())];
    let server = Server::tsx_with(&files, policy).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    let file = human.open(PATH).await;
    let params = json!({
        "summary": "Load the name",
        "actor": ai.session,
        "targets": [{ "document": file.id }],
        "operations": ["set"],
        "code": ["jsx", "logic"],
        "imports": ["*"],
        "leases": [{ "document": file.id, "token": human.acquire(&file.id).await }],
    });
    let begun = human.ok("task.begin", params).await;
    let task = begun["task"]["id"].as_str().unwrap().to_owned();
    Setup {
        server,
        human,
        ai,
        file,
        task,
    }
}

fn load(url: &str) -> Value {
    let code = format!("const load = () => {{\n  void fetch({url});\n}};");
    json!({ "type": "add_function", "component": "ProfileCard", "code": code })
}

impl Setup {
    async fn batch(&self, file: &Document, mut command: Value) -> (Value, Document) {
        command["document"] = json!(file.id);
        command["revision"] = json!(file.revision);
        let params = json!({ "task": self.task, "edits": [command] });
        let done = self.ai.ok("task.batch", params).await;
        let mut draft = done["files"][0].clone();
        draft["id"] = draft["document"].clone();
        (done["task"].clone(), Document::from(&draft))
    }

    fn answer(&self, step: u64, acknowledge: Value) -> Value {
        json!({ "task": self.task, "step": step, "approve": true, "acknowledge": acknowledge })
    }

    fn save(&self, step: u64, acknowledge: Value) -> Value {
        json!({ "task": self.task, "step": step, "acknowledge": acknowledge })
    }

    async fn submit(&self, step: u64) {
        let params = json!({ "task": self.task, "step": step });
        self.ai.ok("task.submit", params).await;
    }
}

#[tokio::test]
async fn an_approval_without_the_host_is_refused() {
    let it = begin(ExecutionPolicy::Ask).await;
    let mut events = it.human.subscribe().await;
    let (task, _) = it.batch(&it.file, load("\"https://a.dev/x\"")).await;
    let [found] = task["capabilities"].as_array().unwrap().as_slice() else {
        panic!("{task}")
    };
    assert_eq!(found["document"], it.file.id);
    assert_eq!(found["kind"], "network");
    assert_eq!(found["host"], "a.dev");
    assert_eq!(found["grant"], "a.dev");
    let heard = events.wait("task.draft").await;
    assert_eq!(heard["capabilities"], task["capabilities"]);

    let old = json!({ "task": it.task, "step": 1, "approve": true });
    let refused = it.human.call("task.execution.resolve", old).await;
    assert_eq!(refused["error"]["code"], "acknowledgement_required");
    let details = &refused["error"]["details"];
    assert_eq!(details["acknowledge"], json!(["a.dev"]));
    assert_eq!(details["capabilities"][0]["host"], "a.dev");
    let wrong = it.answer(1, json!(["b.dev"]));
    let refused = it.human.err("task.execution.resolve", wrong).await;
    assert_eq!(refused, "acknowledgement_required");
    let shown = it
        .human
        .ok("document.preview", json!({ "document": it.file.id }));
    assert!(!shown.await.to_string().contains("a.dev"));
    assert_eq!(it.human.task(&it.task).await["execution"], "pending");

    // Saving runs it too.
    it.submit(1).await;
    let refused = it.human.err("task.commit", it.save(1, json!([]))).await;
    assert_eq!(refused, "acknowledgement_required");
    assert_eq!(it.server.text(PATH), PROFILE);

    // Approved, and nothing to ask again when it is saved.
    let agreed = it.answer(1, json!(["a.dev"]));
    let done = it.human.ok("task.execution.resolve", agreed).await;
    assert_eq!(done["task"]["execution"], "approved");
    assert_eq!(done["task"]["acknowledged"], json!(["a.dev"]));
    let done = it.human.ok("task.commit", it.save(1, json!([]))).await;
    assert_eq!(done["task"]["capabilities"], task["capabilities"]);
    let state = it.human.ok("state.read", json!({})).await;
    let entry = &state["history"]["entries"][0];
    assert_eq!(entry["acknowledged"], task["capabilities"]);
}

#[tokio::test]
async fn a_commit_can_agree_and_a_refusal_needs_nothing() {
    let it = begin(ExecutionPolicy::Never).await;
    it.batch(&it.file, load("url")).await;
    it.submit(1).await;
    let seen = it.human.task(&it.task).await;
    let grant = &seen["capabilities"][0]["grant"];
    assert!(grant.as_str().unwrap().starts_with("runtime:"));
    assert_eq!(seen["capabilities"][0]["unclear"], "address");
    let refused = it.human.err("task.commit", it.save(1, json!([]))).await;
    assert_eq!(refused, "acknowledgement_required");
    it.human.ok("task.commit", it.save(1, json!([grant]))).await;
    assert!(it.server.text(PATH).contains("fetch(url)"));

    let it = begin(ExecutionPolicy::Ask).await;
    it.batch(&it.file, load("url")).await;
    let no = json!({ "task": it.task, "step": 1, "approve": false });
    let done = it.human.ok("task.execution.resolve", no).await;
    assert_eq!(done["task"]["execution"], "denied");
}

#[tokio::test]
async fn every_further_host_is_asked_for_once() {
    let it = begin(ExecutionPolicy::Ask).await;
    let (_, file) = it.batch(&it.file, load("\"https://a.dev/x\"")).await;
    let agreed = it.answer(1, json!(["a.dev"]));
    it.human.ok("task.execution.resolve", agreed).await;
    let more = |name: &str, url: &str| {
        let code = format!("const {name} = () => {{\n  void fetch(\"{url}\");\n}};");
        json!({ "type": "add_function", "component": "ProfileCard", "code": code })
    };
    let (_, file) = it.batch(&file, more("again", "https://a.dev/y")).await;
    let same = it.answer(2, json!([]));
    it.human.ok("task.execution.resolve", same).await;
    it.batch(&file, more("other", "https://b.dev/")).await;
    let old = it.answer(3, json!(["a.dev"]));
    let refused = it.human.call("task.execution.resolve", old).await;
    let left = &refused["error"]["details"]["acknowledge"];
    assert_eq!(*left, json!(["b.dev"]));
}

#[tokio::test]
async fn an_address_in_a_design_edit_waits_like_code() {
    let it = begin(ExecutionPolicy::Ask).await;
    let set = json!({ "type": "set", "id": "n1", "name": "content", "value": "Other" });
    let (task, file) = it.batch(&it.file, set).await;
    assert_eq!(task["execution"], "not_needed");
    let image =
        json!({ "type": "set", "id": "n2", "name": "src", "value": "https://a.dev/me.png" });
    let (task, _) = it.batch(&file, image).await;
    assert_eq!(task["execution"], "pending");
    assert_eq!(task["capabilities"][0]["grant"], "a.dev", "{task}");
    let refused = it
        .human
        .err("task.execution.resolve", it.answer(2, json!([])));
    assert_eq!(refused.await, "acknowledgement_required");

    // The same once more, from the start, is the same question.
    let edit = json!({
        "document": it.file.id,
        "revision": it.file.revision,
        "type": "set",
        "id": "n2",
        "name": "src",
        "value": "https://a.dev/me.png",
    });
    let again = json!({ "task": it.task, "edits": [edit], "fromBase": true });
    let done = it.ai.ok("task.batch", again).await;
    assert_eq!(done["task"]["execution"], "pending");
    let params = json!({ "document": it.file.id });
    let shown = it.human.ok("document.preview", params).await;
    assert!(!shown["source"].to_string().contains("a.dev"));
}

#[tokio::test]
async fn trusted_code_runs_and_says_what_it_does() {
    let it = begin(ExecutionPolicy::TrustedSession).await;
    let (task, _) = it.batch(&it.file, load("\"https://a.dev/x\"")).await;
    assert_eq!(task["execution"], "approved");
    assert_eq!(task["capabilities"][0]["host"], "a.dev");
    it.submit(1).await;
    it.human.ok("task.commit", it.save(1, json!([]))).await;
}

#[tokio::test]
async fn packages_that_the_project_does_not_name_are_marked() {
    let it = begin(ExecutionPolicy::Ask).await;
    let import =
        |module: &str, name: &str| json!({ "type": "add_import", "module": module, "name": name });
    let (_, file) = it.batch(&it.file, import("react", "a")).await;
    let (_, file) = it.batch(&file, import("left-pad", "b")).await;
    let (_, file) = it.batch(&file, import("./other", "c")).await;
    let (task, _) = it.batch(&file, import("node:fs", "d")).await;
    let mut found: Vec<_> = (task["capabilities"].as_array().unwrap().iter())
        .map(|c| {
            (
                c["name"].as_str().unwrap(),
                c["kind"].as_str().unwrap(),
                &c["missing"],
            )
        })
        .collect();
    found.sort_by_key(|(name, ..)| *name);
    let (yes, no) = (json!(true), json!(false));
    assert_eq!(
        found,
        [
            ("./other", "import", &no),
            ("left-pad", "import", &yes),
            ("node:fs", "node", &no),
            ("react", "import", &no),
        ]
    );
}

#[tokio::test]
async fn a_kept_draft_still_asks_after_a_restart() {
    let it = begin(ExecutionPolicy::Ask).await;
    it.batch(&it.file, load("\"https://a.dev/x\"")).await;
    it.submit(1).await;
    let Setup {
        server,
        human,
        ai,
        task,
        ..
    } = it;
    // As an earlier version of the server wrote it.
    let kept = server.path(".nox-studio/drafts.json");
    let dir = server.dir.clone();
    drop((human, ai));
    server.stop().await;
    let mut written: Value = serde_json::from_slice(&std::fs::read(&kept).unwrap()).unwrap();
    let old = &mut written["tasks"][0]["task"];
    for name in ["acknowledged", "reached"] {
        old.as_object_mut().unwrap().remove(name).unwrap();
    }
    for draft in old["drafts"].as_object_mut().unwrap().values_mut() {
        draft.as_object_mut().unwrap().remove("reached").unwrap();
    }
    std::fs::write(&kept, written.to_string()).unwrap();
    let server = Server::tsx_in(dir, |_: &mut Settings| {}).await;
    let human = server.client("human").await;
    human.ok("task.adopt", json!({ "task": task })).await;
    let save = json!({ "task": task, "step": 1 });
    assert_eq!(
        human.err("task.commit", save).await,
        "acknowledgement_required"
    );
}

#[tokio::test]
async fn a_host_that_undo_brings_back_has_to_be_agreed_to() {
    let it = begin(ExecutionPolicy::Ask).await;
    let (loads, draft) = it.batch(&it.file, load("\"https://a.dev/x\"")).await;
    let quiet = json!({
        "type": "replace_declaration",
        "symbol": "ProfileCard.load",
        "code": "const load = () => {};",
    });
    let (task, _) = it.batch(&draft, quiet).await;
    assert_eq!(task["capabilities"], json!([]));
    let agreed = it.answer(2, json!([]));
    it.human.ok("task.execution.resolve", agreed).await;

    let undo = json!({ "task": it.task, "steps": 1 });
    let task = it.ai.ok("task.undo", undo).await["task"].clone();
    assert_eq!(task["capabilities"], loads["capabilities"]);
    assert_eq!(task["execution"], "pending");
    let shown = json!({ "document": it.file.id });
    let shown = it.human.ok("document.preview", shown).await;
    assert!(!shown.to_string().contains("a.dev"));
    let refused = it.answer(3, json!([]));
    let refused = it.human.err("task.execution.resolve", refused).await;
    assert_eq!(refused, "acknowledgement_required");
}
