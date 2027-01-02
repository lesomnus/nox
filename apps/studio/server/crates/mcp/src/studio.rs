//! The session of the agent on the edit server. Protocol: `apps/studio/server/PROTOCOL.md`.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex as Shared;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tokio::sync::Mutex;
use tokio::time::sleep;

use crate::tools::Sent;

/// A lease lasts a minute.
const RENEWAL: Duration = Duration::from_secs(20);
/// An agent that has not used a tool for this long has stopped without saying so. Its leases
/// expire, and the person gets the files back.
const IDLE: Duration = Duration::from_secs(10 * 60);
const RETRIES: u32 = 4;

/// Where the edit server is.
pub enum Source {
    /// `agent.json`, which the server writes for each run.
    File(PathBuf),
    Fixed {
        url: String,
        token: String,
        catalog: Option<PathBuf>,
    },
}

/// Why something was not done, in the form the edit server uses.
#[derive(Debug, Clone)]
pub struct Failure {
    pub code: String,
    pub message: String,
    pub details: Value,
}

impl Failure {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            details: Value::Null,
        }
    }

    pub fn view(&self) -> Value {
        let mut error = json!({ "code": self.code, "message": self.message });
        if !self.details.is_null() && self.details != json!({}) {
            error["details"] = self.details.clone();
        }
        json!({ "error": error })
    }
}

pub type Outcome<T> = Result<T, Failure>;

#[derive(Clone)]
struct Session {
    url: String,
    token: String,
    id: String,
    key: String,
}

pub struct Studio {
    source: Source,
    label: String,
    /// Opened by somebody else, who also closes it.
    borrowed: Option<(String, String)>,
    session: Mutex<Option<Session>>,
    used: Shared<Instant>,
    /// The request IDs of edits, so that a tool call that is sent again is not applied again.
    pub sent: Shared<HashMap<String, String>>,
    pub failed: Shared<HashMap<String, u32>>,
    /// The last edits as they came first, newest first.
    pub edits: Shared<VecDeque<Sent>>,
    /// How often a result was held back for its types, and for which, by task.
    pub held: Shared<HashMap<String, (u32, HashSet<String>)>>,
    /// The last check of types took too long.
    pub slow: AtomicBool,
    /// What the browser found last about the layout of a document.
    pub layout: Shared<Option<(Value, Value)>>,
    /// No browser told it in time.
    pub blind: AtomicBool,
    http: reqwest::Client,
}

pub fn request_id() -> String {
    let mut bytes = [0; 16];
    // The ID only has to differ from the others of this session.
    if getrandom::fill(&mut bytes).is_err() {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
        bytes = now.unwrap_or_default().as_nanos().to_be_bytes();
    }
    hex::encode(bytes)
}

impl Studio {
    pub fn new(source: Source, label: String, borrowed: Option<(String, String)>) -> Self {
        Self {
            source,
            label,
            borrowed,
            session: Mutex::new(None),
            used: Shared::new(Instant::now()),
            sent: Shared::default(),
            failed: Shared::default(),
            edits: Shared::default(),
            held: Shared::default(),
            slow: AtomicBool::new(false),
            layout: Shared::default(),
            blind: AtomicBool::new(false),
            // Loopback never needs a proxy, and one must not see the token.
            http: reqwest::Client::builder()
                .no_proxy()
                .build()
                .unwrap_or_default(),
        }
    }

    /// Whether this serves the chat of Studio, which waits for an answer as long as it takes.
    pub fn is_chat(&self) -> bool {
        self.borrowed.is_some()
    }

    pub fn touch(&self) {
        if let Ok(mut used) = self.used.lock() {
            *used = Instant::now();
        }
    }

    fn idle(&self) -> bool {
        self.used.lock().is_ok_and(|used| used.elapsed() > IDLE)
    }

    fn address(&self) -> Outcome<(String, String)> {
        let missing = || {
            let looked = match &self.source {
                Source::File(path) => {
                    let path = std::path::absolute(path).unwrap_or_else(|_| path.clone());
                    let directory = path.parent().unwrap_or(&path).display().to_string();
                    format!(": {directory} has no agent.json")
                }
                Source::Fixed { .. } => String::new(),
            };
            Failure::new(
                "studio_not_running",
                format!(
                    "No Nox Studio is running for this workspace{looked}. Ask the user to start it with `npx nox-studio`, or with `npm run dev:studio` in the checkout of Nox. If it runs with `--config <file>`, `nox-studio mcp` needs the same file as `--project-config <file>`."
                ),
            )
        };
        match &self.source {
            Source::Fixed { url, token, .. } => Ok((url.clone(), token.clone())),
            Source::File(path) => {
                let text = fs::read_to_string(path).map_err(|_| missing())?;
                let file: Value = serde_json::from_str(&text).map_err(|_| missing())?;
                let field = |name: &str| file[name].as_str().map(str::to_owned);
                Ok((
                    field("url").ok_or_else(missing)?,
                    field("agentToken").ok_or_else(missing)?,
                ))
            }
        }
    }

    /// The catalog of the workspace as JSON, if it is not the one that this program was built with.
    pub fn catalog(&self) -> Option<String> {
        let path = match &self.source {
            Source::Fixed { catalog, .. } => catalog.clone()?,
            Source::File(path) => {
                let file: Value = serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?;
                file["catalog"].as_str()?.into()
            }
        };
        fs::read_to_string(path).ok()
    }

    /// The current session, or a new one.
    async fn session(&self) -> Outcome<Session> {
        let mut current = self.session.lock().await;
        if let Some(session) = &*current {
            return Ok(session.clone());
        }
        let (url, token) = self.address()?;
        let mut session = Session {
            url,
            token,
            id: String::new(),
            key: String::new(),
        };
        if let Some((id, key)) = &self.borrowed {
            (session.id, session.key) = (id.clone(), key.clone());
        } else {
            let params = json!({ "kind": "ai", "label": self.label });
            let opened = self
                .post(&session, &request_id(), "session.open", &params)
                .await?;
            let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
            session.id = text(&opened["session"]["id"]);
            session.key = text(&opened["key"]);
        }
        *current = Some(session.clone());
        Ok(session)
    }

    pub async fn id(&self) -> Outcome<String> {
        Ok(self.session().await?.id)
    }

    pub async fn call(&self, op: &str, params: Value) -> Outcome<Value> {
        self.call_as(&request_id(), op, params).await
    }

    /// Sends a request with this ID. If the edit server has seen it before, it answers as it did
    /// then.
    pub async fn call_as(&self, id: &str, op: &str, params: Value) -> Outcome<Value> {
        let session = self.session().await?;
        let result = self.post(&session, id, op, &params).await;
        let Err(failure) = &result else {
            return result;
        };
        let gone = matches!(
            failure.code.as_str(),
            "session_invalid" | "unauthorized" | "unavailable"
        );
        if !gone {
            return result;
        }
        // The server may have started again, with a new address and without the tasks.
        {
            let mut current = self.session.lock().await;
            if current.as_ref().is_some_and(|c| c.key == session.key) {
                *current = None;
            }
        }
        if self.borrowed.is_some() || op != "state.read" {
            return Err(Failure::new(
                "session_lost",
                "The connection to Nox Studio was lost, and open tasks with it. Read the current task again.",
            ));
        }
        let session = self.session().await?;
        self.post(&session, id, op, &params).await
    }

    /// Sends the same request again after a network failure, which is safe.
    async fn post(&self, to: &Session, id: &str, op: &str, params: &Value) -> Outcome<Value> {
        let body = json!({ "requestId": id, "op": op, "params": params });
        for attempt in 0..RETRIES {
            let mut request = self
                .http
                .post(format!("{}/v1/rpc", to.url))
                .bearer_auth(&to.token)
                .timeout(Duration::from_secs(30))
                .json(&body);
            if !to.key.is_empty() {
                request = request.header("x-nox-session", &to.key);
            }
            if let Ok(response) = request.send().await
                && let Ok(mut reply) = response.json::<Value>().await
            {
                if reply["ok"] == true {
                    return Ok(reply["result"].take());
                }
                let error = &mut reply["error"];
                return Err(Failure {
                    code: error["code"].as_str().unwrap_or("internal").to_owned(),
                    message: error["message"].as_str().unwrap_or_default().to_owned(),
                    details: error["details"].take(),
                });
            }
            sleep(Duration::from_millis(100 << attempt)).await;
        }
        Err(Failure::new(
            "unavailable",
            "The Nox Studio edit server does not answer.",
        ))
    }

    /// The state of the server and the open tasks of this session.
    pub async fn state(&self) -> Outcome<(Value, Vec<Value>)> {
        let state = self.call("state.read", json!({})).await?;
        let me = self.id().await?;
        let mine = list(&state["tasks"])
            .iter()
            .filter(|t| t["actor"] == me && is_open(t))
            .cloned()
            .collect();
        Ok((state, mine))
    }

    /// Ends the session, which returns the files to the person at once.
    pub async fn leave(&self) {
        let session = self.session.lock().await.take();
        if let (Some(session), None) = (session, &self.borrowed) {
            let (id, params) = (request_id(), json!({}));
            let close = self.post(&session, &id, "session.close", &params);
            let _ = tokio::time::timeout(Duration::from_secs(2), close).await;
        }
    }

    async fn renew(&self) -> Outcome<()> {
        // This also keeps the session itself alive.
        let (state, mine) = self.state().await?;
        if self.idle() {
            return Ok(());
        }
        let me = self.id().await?;
        let working = |document: &Value| {
            mine.iter()
                .any(|t| t["state"] != "submitted" && list(&t["attached"]).contains(document))
        };
        let leases: Vec<_> = list(&state["leases"])
            .iter()
            .filter(|l| l["owner"] == me && working(&l["document"]))
            .map(|l| json!({ "document": l["document"], "token": l["token"] }))
            .collect();
        if !leases.is_empty() {
            self.call("lease.renew", json!({ "leases": leases }))
                .await?;
        }
        Ok(())
    }
}

/// Opens the session, so that people can delegate to it, and holds the leases of its tasks.
pub async fn keep_alive(studio: std::sync::Arc<Studio>) {
    loop {
        let pause = match studio.renew().await {
            Ok(()) => RENEWAL,
            // Studio may not have started yet.
            Err(_) => Duration::from_secs(3),
        };
        sleep(pause).await;
    }
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

pub fn is_open(task: &Value) -> bool {
    matches!(
        task["state"].as_str(),
        Some("editing" | "previewed" | "submitted")
    )
}
