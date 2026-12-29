use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use nox_studio_server::clock::Clock;
use nox_studio_server::disk::{Disk, RealDisk};
use nox_studio_server::engine_api::{
    Action, BatchError, EditCommand, EditError, Edited, Engine, Model, Scalar, Scope, ScopeTarget,
};
use nox_studio_server::http::{Access, serve};
use nox_studio_server::studio::{ExecutionPolicy, Settings, Studio};
use nox_studio_server::tsx::TsxEngine;
use nox_studio_server::workspace::revision;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

pub const TOKEN: &str = "user-token-for-tests";
pub const AGENT_TOKEN: &str = "agent-token-for-tests";
pub const ORIGIN: &str = "http://127.0.0.1:6010";

#[derive(Default)]
pub struct FakeClock(AtomicU64);

impl FakeClock {
    pub fn advance(&self, ms: u64) {
        self.0.fetch_add(ms, Ordering::SeqCst);
    }
}

impl Clock for FakeClock {
    fn now(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
}

/// Edits plain text. A node id is a piece of text that occurs exactly once.
pub struct TextEngine;

fn locate(source: &str, id: &str) -> Result<usize, EditError> {
    let mut found = source.match_indices(id);
    match (found.next(), found.next()) {
        (Some((at, _)), None) => Ok(at),
        _ => Err(EditError::new(format!("{id:?} is not a unique node."))),
    }
}

fn change(source: &str, action: &Action) -> Result<String, EditError> {
    match action {
        Action::Set { id, value, .. } => {
            let at = locate(source, id)?;
            let value = match value {
                Scalar::Text(text) if text == "panic" => panic!("engine bug"),
                Scalar::Text(text) => text.clone(),
                Scalar::Number(number) => number.to_string(),
                Scalar::Boolean(flag) => flag.to_string(),
                _ => return Err(EditError::new("This engine only sets scalars.")),
            };
            Ok(source[..at].to_owned() + &value + &source[at + id.len()..])
        }
        Action::Insert { id, name, .. } => {
            let end = locate(source, id)? + id.len();
            Ok(source[..end].to_owned() + name + &source[end..])
        }
        Action::Move { id, to, .. } => {
            let (a, b) = (locate(source, id)?, locate(source, to)?);
            if a + id.len() > b {
                return Err(EditError::new("Only forward moves are supported."));
            }
            Ok(source[..a].to_owned()
                + to
                + &source[a + id.len()..b]
                + id
                + &source[b + to.len()..])
        }
        _ => Err(EditError::new("This engine only sets, inserts and moves.")),
    }
}

/// The name of the last `function` before the node.
fn component(source: &str, action: &Action) -> Result<String, EditError> {
    let (Action::Set { id, .. } | Action::Insert { id, .. } | Action::Move { id, .. }) = action
    else {
        return Err(EditError::new("Unknown command."));
    };
    let before = &source[..locate(source, id)?];
    let start = before
        .rfind("function ")
        .ok_or_else(|| EditError::new("The node is outside every component."))?;
    let name = before[start + "function ".len()..].split('(').next();
    Ok(name.unwrap_or_default().to_owned())
}

impl Engine for TextEngine {
    fn inspect(&self, source: &str, file: &str) -> Model {
        Model {
            revision: revision(source),
            file: file.to_owned(),
            ..Model::default()
        }
    }

    fn edit(
        &self,
        source: &str,
        _file: &str,
        scope: &Scope,
        commands: &[EditCommand],
    ) -> Result<Edited, BatchError> {
        let mut text = source.to_owned();
        let mut renumbered = false;
        for (index, command) in commands.iter().enumerate() {
            let result = (|| {
                let EditCommand::Design(command) = command else {
                    return Err(EditError::new("This engine knows no code."));
                };
                if renumbered {
                    return Err(EditError::new("This engine cannot follow nodes."));
                }
                renumbered = !matches!(command.action, Action::Set { .. });
                if !scope.targets.contains(&ScopeTarget::File) {
                    let name = component(&text, &command.action)?;
                    if !scope.targets.contains(&ScopeTarget::Component(name)) {
                        return Err(EditError::with_code("out_of_scope", "Out of scope."));
                    }
                }
                change(&text, &command.action)
            })();
            text = result.map_err(|error| BatchError { index, error })?;
        }
        Ok(Edited {
            source: text,
            nodes: Vec::new(),
            summary: Default::default(),
            shown: None,
        })
    }
}

/// The real disk, except that the publish with the given number fails. A failure can also cut
/// the power: nothing after it reaches the disk either.
#[derive(Default)]
pub struct BrokenDisk {
    pub fail_publish: AtomicU64,
    pub power_cut: bool,
    published: AtomicU64,
    off: AtomicBool,
}

impl BrokenDisk {
    pub fn failing(publish: u64, power_cut: bool) -> Arc<Self> {
        Arc::new(Self {
            fail_publish: AtomicU64::new(publish),
            power_cut,
            ..Self::default()
        })
    }

    fn powered(&self) -> io::Result<()> {
        if self.off.load(Ordering::SeqCst) {
            return Err(io::Error::other("the power is off"));
        }
        Ok(())
    }
}

impl Disk for BrokenDisk {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        self.powered()?;
        RealDisk.read(path)
    }

    fn stage(&self, target: &Path, staged: &Path, bytes: &[u8]) -> io::Result<()> {
        self.powered()?;
        RealDisk.stage(target, staged, bytes)
    }

    fn publish(&self, staged: &Path, target: &Path) -> io::Result<()> {
        self.powered()?;
        let count = self.published.fetch_add(1, Ordering::SeqCst) + 1;
        if count == self.fail_publish.load(Ordering::SeqCst) {
            self.off.store(self.power_cut, Ordering::SeqCst);
            return Err(io::Error::other("no space left"));
        }
        RealDisk.publish(staged, target)
    }

    fn discard(&self, staged: &Path) -> io::Result<()> {
        self.powered()?;
        RealDisk.discard(staged)
    }

    fn create(&self, target: &Path, bytes: &[u8]) -> io::Result<()> {
        RealDisk.create(target, bytes)
    }
}

pub struct Server {
    pub dir: Arc<TempDir>,
    pub clock: Arc<FakeClock>,
    pub studio: Arc<Studio>,
    pub address: String,
    task: JoinHandle<()>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub fn workspace(files: &[(&str, &str)]) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, source) in files {
        let path = dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, source).unwrap();
    }
    dir
}

impl Server {
    pub async fn start(files: &[(&str, &str)]) -> Self {
        Self::with(workspace(files), Arc::new(RealDisk), |_| {}).await
    }

    pub async fn with(
        dir: impl Into<Arc<TempDir>>,
        disk: Arc<dyn Disk>,
        configure: impl FnOnce(&mut Settings),
    ) -> Self {
        let dir = dir.into();
        let clock = Arc::new(FakeClock::default());
        let mut settings = Settings::new(dir.path());
        configure(&mut settings);
        Self::run(dir, Arc::new(TextEngine), disk, settings, clock).await
    }

    /// A server with the engine of the binary.
    pub async fn tsx(files: &[(&str, &str)]) -> Self {
        Self::tsx_with(files, ExecutionPolicy::Ask).await
    }

    pub async fn tsx_with(files: &[(&str, &str)], policy: ExecutionPolicy) -> Self {
        let dir = workspace(files);
        let mut settings = Settings::new(dir.path());
        settings.execution = policy;
        let engine = Arc::new(TsxEngine::default());
        Self::run(
            dir.into(),
            engine,
            Arc::new(RealDisk),
            settings,
            Arc::default(),
        )
        .await
    }

    /// The same in a directory with more than its files.
    pub async fn tsx_in(
        dir: impl Into<Arc<TempDir>>,
        configure: impl FnOnce(&mut Settings),
    ) -> Self {
        let dir = dir.into();
        let mut settings = Settings::new(dir.path());
        configure(&mut settings);
        let catalog = settings.catalog.as_ref().map(fs::read_to_string);
        let engine = TsxEngine::new(catalog.transpose().unwrap().as_deref()).unwrap();
        let (engine, disk) = (Arc::new(engine), Arc::new(RealDisk));
        Self::run(dir, engine, disk, settings, Arc::default()).await
    }

    async fn run(
        dir: Arc<TempDir>,
        engine: Arc<dyn Engine>,
        disk: Arc<dyn Disk>,
        settings: Settings,
        clock: Arc<FakeClock>,
    ) -> Self {
        let studio = Studio::new(settings, engine, disk, clock.clone()).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let access = Access {
            token: TOKEN.into(),
            agent_token: AGENT_TOKEN.into(),
            origins: vec![ORIGIN.into()],
            hosts: vec![address.clone()],
        };
        let served = studio.clone();
        let task = tokio::spawn(async move {
            serve(listener, served, access, std::future::pending())
                .await
                .unwrap();
        });
        Self {
            dir,
            clock,
            studio,
            address,
            task,
        }
    }

    /// Stops the server like a killed process and starts another one on the same workspace.
    /// Every client has to be dropped before.
    pub async fn restart(self) -> Self {
        let dir = self.dir.clone();
        self.stop().await;
        Self::with(dir, Arc::new(RealDisk), |_| {}).await
    }

    pub async fn stop(self) {
        let studio = Arc::downgrade(&self.studio);
        let (lock, started) = (self.path(".nox-studio/server.lock"), Instant::now());
        let _dir = self.dir.clone();
        drop(self);
        while studio.strong_count() > 0 {
            tokio::task::yield_now().await;
        }
        // The count is zero before the last owner, on any thread, has closed the files.
        let lock = fs::File::open(lock).unwrap();
        while lock.try_lock().is_err() {
            assert!(started.elapsed() < Duration::from_secs(10), "still locked");
            tokio::time::sleep(Duration::from_millis(1)).await;
        }
    }

    pub fn path(&self, relative: &str) -> PathBuf {
        self.dir.path().join(relative)
    }

    pub fn text(&self, relative: &str) -> String {
        fs::read_to_string(self.path(relative)).unwrap()
    }

    pub async fn client(&self, kind: &str) -> Client {
        let token = if kind == "ai" { AGENT_TOKEN } else { TOKEN };
        let mut client = Client {
            http: reqwest::Client::new(),
            address: self.address.clone(),
            token: token.into(),
            key: String::new(),
            session: String::new(),
        };
        let opened = client
            .ok("session.open", json!({ "kind": kind, "label": "test" }))
            .await;
        client.key = opened["key"].as_str().unwrap().into();
        client.session = opened["session"]["id"].as_str().unwrap().into();
        client
    }
}

#[derive(Clone)]
pub struct Client {
    pub http: reqwest::Client,
    pub address: String,
    pub token: String,
    pub key: String,
    pub session: String,
}

impl Client {
    pub async fn send(&self, id: &str, op: &str, params: Value) -> (u16, Value) {
        let response = self
            .http
            .post(format!("http://{}/v1/rpc", self.address))
            .bearer_auth(&self.token)
            .header("x-nox-session", &self.key)
            .json(&json!({ "requestId": id, "op": op, "params": params }))
            .send()
            .await
            .unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    pub async fn call(&self, op: &str, params: Value) -> Value {
        // Unique in the process: IDs of session.open are shared by all clients of a run token.
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let id = NEXT.fetch_add(1, Ordering::SeqCst);
        self.send(&format!("auto-{id}"), op, params).await.1
    }

    #[track_caller]
    pub fn ok(&self, op: &str, params: Value) -> impl Future<Output = Value> + use<> {
        let caller = std::panic::Location::caller();
        let op = op.to_owned();
        let client = self.clone();
        async move {
            let reply = client.call(&op, params).await;
            assert_eq!(reply["ok"], true, "{op} at {caller}: {reply}");
            reply["result"].clone()
        }
    }

    /// The error code of a request that must fail.
    #[track_caller]
    pub fn err(&self, op: &str, params: Value) -> impl Future<Output = String> + use<> {
        let caller = std::panic::Location::caller();
        let op = op.to_owned();
        let client = self.clone();
        async move {
            let reply = client.call(&op, params).await;
            assert_eq!(reply["ok"], false, "{op} at {caller}: {reply}");
            reply["error"]["code"].as_str().unwrap().to_owned()
        }
    }

    pub async fn open(&self, path: &str) -> Document {
        let result = self.ok("document.open", json!({ "path": path })).await;
        Document::from(&result["document"])
    }

    pub async fn read(&self, document: &str) -> Document {
        let result = self
            .ok("document.read", json!({ "document": document }))
            .await;
        Document::from(&result["document"])
    }

    pub async fn acquire(&self, document: &str) -> u64 {
        let result = self
            .ok("lease.acquire", json!({ "documents": [document] }))
            .await;
        result["leases"][0]["token"].as_u64().unwrap()
    }

    /// Parameters of a save, with the lease this client gets for it.
    pub async fn save_params(&self, document: &Document, source: &str) -> Value {
        json!({
            "document": document.id,
            "token": self.acquire(&document.id).await,
            "baseRevision": document.revision,
            "source": source,
        })
    }

    pub async fn save(&self, document: &Document, source: &str) -> Value {
        let params = self.save_params(document, source).await;
        self.ok("document.save", params).await
    }

    pub async fn subscribe(&self) -> Events {
        let mut request = format!("ws://{}/v1/events", self.address)
            .into_client_request()
            .unwrap();
        // Exactly what a browser can send.
        let offer = format!("nox-studio.v1, token.{}, session.{}", self.token, self.key);
        request
            .headers_mut()
            .insert("sec-websocket-protocol", offer.parse().unwrap());
        request
            .headers_mut()
            .insert("origin", ORIGIN.parse().unwrap());
        let (socket, response) = connect_async(request).await.unwrap();
        assert_eq!(
            response.headers()["sec-websocket-protocol"],
            "nox-studio.v1"
        );
        let mut events = Events {
            socket,
            snapshot: Value::Null,
            seq: 0,
        };
        events.snapshot = events.message().await;
        assert_eq!(events.snapshot["type"], "snapshot");
        events.seq = events.snapshot["seq"].as_u64().unwrap();
        events
    }
}

#[derive(Debug, Clone)]
pub struct Document {
    pub id: String,
    pub revision: String,
    pub source: String,
}

impl From<&Value> for Document {
    fn from(value: &Value) -> Self {
        let text = |name: &str| value[name].as_str().unwrap().to_owned();
        Self {
            id: text("id"),
            revision: text("revision"),
            source: text("source"),
        }
    }
}

pub struct Events {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    pub snapshot: Value,
    seq: u64,
}

impl Events {
    async fn message(&mut self) -> Value {
        loop {
            let message = tokio::time::timeout(Duration::from_secs(10), self.socket.next())
                .await
                .expect("no message arrived")
                .expect("the stream ended")
                .unwrap();
            if message.is_text() {
                return serde_json::from_str(message.to_text().unwrap()).unwrap();
            }
        }
    }

    /// The next event. Its sequence number must directly follow the previous one.
    pub async fn event(&mut self) -> Value {
        let event = self.message().await;
        assert_eq!(event["type"], "event");
        self.seq += 1;
        assert_eq!(event["seq"], self.seq, "{event}");
        event
    }

    pub async fn until_snapshot(&mut self) -> Value {
        loop {
            let message = self.message().await;
            if message["type"] == "snapshot" {
                self.seq = message["seq"].as_u64().unwrap();
                return message;
            }
        }
    }

    /// Skips to the next event with this name and returns its data.
    pub async fn wait(&mut self, name: &str) -> Value {
        loop {
            let event = self.event().await;
            if event["event"] == name {
                return event["data"].clone();
            }
        }
    }
}

pub fn write(path: &Path, source: &str) {
    fs::write(path, source).unwrap();
}

/// Begins a task on whole documents with every operation allowed.
pub async fn begin(caller: &Client, actor: &Client, documents: &[&Document]) -> String {
    let mut leases = Vec::new();
    for document in documents {
        leases
            .push(json!({ "document": document.id, "token": caller.acquire(&document.id).await }));
    }
    let targets: Vec<_> = documents
        .iter()
        .map(|d| json!({ "document": d.id }))
        .collect();
    let params = json!({
        "summary": "test task",
        "actor": actor.session,
        "targets": targets,
        "operations": [
            "set", "unset", "insert", "move", "reparent", "wrap", "unwrap", "retag", "paste", "duplicate", "remove", "extract", "expose",
        ],
        "leases": leases,
    });
    let result = caller.ok("task.begin", params).await;
    result["task"]["id"].as_str().unwrap().to_owned()
}

/// Replaces one unique piece of text.
pub fn set(document: &Document, from: &str, to: &str) -> Value {
    json!({
        "document": document.id,
        "revision": document.revision,
        "type": "set",
        "id": from,
        "name": "text",
        "value": to,
    })
}

impl Client {
    /// Applies a batch and returns the drafts it produced.
    pub async fn batch(&self, task: &str, edits: Value) -> Vec<Document> {
        let result = self
            .ok("task.batch", json!({ "task": task, "edits": edits }))
            .await;
        let files = result["files"].as_array().unwrap();
        files
            .iter()
            .map(|file| {
                let mut file = file.clone();
                file["id"] = file["document"].clone();
                Document::from(&file)
            })
            .collect()
    }

    pub async fn preview(&self, task: &str) -> Value {
        self.ok("task.preview", json!({ "task": task })).await
    }

    pub async fn commit(&self, task: &str) -> Value {
        let step = self.preview(task).await["task"]["step"].clone();
        self.ok("task.commit", json!({ "task": task, "step": step }))
            .await
    }

    /// The task as everybody sees it.
    pub async fn task(&self, id: &str) -> Value {
        let state = self.ok("state.read", json!({})).await;
        let tasks = state["tasks"].as_array().unwrap();
        tasks.iter().find(|t| t["id"] == id).unwrap().clone()
    }

    pub async fn owner(&self, document: &Document) -> Option<String> {
        let state = self.ok("state.read", json!({})).await;
        let leases = state["leases"].as_array().unwrap();
        let lease = leases.iter().find(|l| l["document"] == document.id)?;
        Some(lease["owner"].as_str().unwrap().to_owned())
    }
}
