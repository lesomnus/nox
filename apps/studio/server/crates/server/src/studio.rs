//! The server core: one lock around all state, entered once per request.
//!
//! Requests, disk notifications and timers all take the same lock. That is what orders events,
//! serializes writes, and makes a lease check and the write it guards one step.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::broadcast;

use crate::captures::Captures;
use crate::checks::Checks;
use crate::clock::Clock;
use crate::conditions::Published;
use crate::disk::{Disk, sync_directory};
use crate::documents::{Change, Documents, Models};
use crate::engine_api::{Engine, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::history::{self, Direction, History};
use crate::journal::{Journal, Record, Recovery};
use crate::kept::Kept;
use crate::leases::Leases;
use crate::prepare::{Prepared, saving};
use crate::preview::Reports;
use crate::protocol::{
    DocumentSave, Envelope, LeaseGrant, Reply, Request, SessionKind, SessionOpen, TaskBatch,
};
use crate::selection::Selections;
use crate::sessions::{Replay, Replays, Sessions, hashed};
use crate::tasks::{Keeper, Tasks};
use crate::watch::Watcher;
use crate::workspace::{STATE_DIR, Workspace};

#[derive(Debug, Clone)]
pub struct Settings {
    pub root: PathBuf,
    /// Directories below the root with the sources of Studio itself, which cannot be opened.
    pub own: Vec<PathBuf>,
    /// Where the journal is kept. It must not be shared with another workspace.
    pub state_dir: PathBuf,
    /// How long to wait at the start for another server of this workspace to end.
    pub patience: Duration,
    /// How long a session without an event stream may stay silent.
    pub session_ttl: u64,
    /// How long a session may be without its event stream before it loses what it holds. A reload
    /// takes less.
    pub away_grace: u64,
    /// The lease duration unless a request names one.
    pub lease_ttl: u64,
    /// How long a file may be gone before it counts as deleted.
    pub missing_grace: u64,
    /// How often to compare open documents with the disk in case the file system lost a
    /// notification.
    pub poll_every: u64,
    /// How many undo entries to keep, and how many bytes of snapshots.
    pub history_entries: usize,
    pub history_bytes: usize,
    pub execution: ExecutionPolicy,
    /// The file with what can be edited, which `catalog.reload` reads again.
    pub catalog: Option<PathBuf>,
}

/// When code that an AI session wrote may run in a preview before it is committed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExecutionPolicy {
    /// After the approver of the task allowed it, for each version that adds code.
    #[default]
    Ask,
    /// At once, in every task that a human session delegated.
    TrustedSession,
    /// Not at all. It runs only once the approver committed it.
    Never,
}

impl Settings {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        let root = root.into();
        Self {
            state_dir: root.join(STATE_DIR),
            root,
            patience: Duration::ZERO,
            own: Vec::new(),
            session_ttl: 5 * 60_000,
            away_grace: 1_200,
            lease_ttl: 60_000,
            missing_grace: 300,
            poll_every: 2_000,
            history_entries: 80,
            history_bytes: 64 * 1024 * 1024,
            execution: ExecutionPolicy::Ask,
            catalog: None,
        }
    }
}

/// Which run token authenticated the caller. The agent token cannot act as a human.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Principal {
    User,
    Agent,
}

/// The caller of the request being handled.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct Actor {
    pub id: String,
    pub kind: SessionKind,
    pub label: String,
}

pub struct Studio {
    core: Mutex<Core>,
}

pub(crate) struct Core {
    pub settings: Settings,
    pub epoch: String,
    pub seq: u64,
    pub events: broadcast::Sender<Arc<str>>,
    pub clock: Arc<dyn Clock>,
    pub disk: Arc<dyn Disk>,
    pub engine: Arc<dyn Engine>,
    pub workspace: Workspace,
    pub sessions: Sessions,
    pub replays: Replays,
    pub documents: Documents,
    /// The read-only documents that a person wants to save all the same, with the session.
    pub overwrites: BTreeSet<(String, String)>,
    pub leases: Leases,
    pub tasks: Tasks,
    pub history: History,
    pub kept: Kept,
    /// The sessions with entries in the history, also those that ended, with their hashed keys.
    pub owners: BTreeMap<String, String>,
    /// Whether the history and the drafts of the last run were read. An interrupted write has to be undone before.
    pub restored: bool,
    pub reports: Reports,
    pub selections: Selections,
    pub conditions: Published,
    pub captures: Captures,
    pub checks: Checks,
    pub models: Models,
    pub journal: Journal,
    pub keeper: Keeper,
    /// A write that was interrupted and could not be undone yet.
    pub interrupted: Option<Record>,
    pub recovery: Option<Recovery>,
    /// New content that the request which has the lock wrote before. See `prepare.rs`.
    pub prepared: Vec<Prepared>,
    /// Directories with replaced files, which are synchronized without anybody waiting for it.
    pub settling: Sender<PathBuf>,
    pub watcher: Watcher,
    /// When this run began. The windows of the last one come back a moment later.
    pub started: u64,
    polled: u64,
}

/// 128 random bits, hex encoded.
pub fn secret() -> std::io::Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(std::io::Error::other)?;
    Ok(hex::encode(bytes))
}

impl Studio {
    pub fn new(
        settings: Settings,
        engine: Arc<dyn Engine>,
        disk: Arc<dyn Disk>,
        clock: Arc<dyn Clock>,
    ) -> std::io::Result<Arc<Self>> {
        let workspace = Workspace::new(&settings.root, &settings.own)?;
        let journal = Journal::open(&settings.state_dir, settings.patience)?;
        let interrupted = journal.load()?;
        let keeper = Keeper::new(&settings.state_dir);
        let notes = journal.notes();
        let (watcher, watching) = Watcher::new();
        let started = clock.now();
        let (settling, settled) = channel::<PathBuf>();
        std::thread::spawn(move || {
            while let Ok(first) = settled.recv() {
                let more: std::collections::BTreeSet<_> =
                    std::iter::once(first).chain(settled.try_iter()).collect();
                for directory in more {
                    let _ = sync_directory(&directory);
                }
            }
        });
        let studio = Arc::new(Self {
            core: Mutex::new(Core {
                epoch: secret()?,
                seq: 0,
                events: broadcast::channel(1024).0,
                clock,
                disk,
                engine,
                workspace,
                sessions: Sessions::default(),
                replays: Replays::default(),
                documents: Documents::new(),
                leases: Leases::default(),
                tasks: Tasks::default(),
                history: History::default(),
                kept: Kept::new(&settings.state_dir),
                owners: BTreeMap::new(),
                overwrites: BTreeSet::new(),
                restored: false,
                reports: Reports::default(),
                selections: Selections::default(),
                conditions: Published::default(),
                captures: Captures::default(),
                checks: Checks::default(),
                models: Models::default(),
                journal,
                keeper,
                interrupted,
                recovery: None,
                prepared: Vec::new(),
                settling,
                watcher,
                started,
                polled: 0,
                settings,
            }),
        });
        {
            let mut core = studio.lock();
            core.recover();
            if core.interrupted.is_none() {
                notes.sweep(&*core.disk, &core.workspace);
            }
        }
        watching.start(Arc::downgrade(&studio))?;
        Ok(studio)
    }

    pub(crate) fn lock(&self) -> MutexGuard<'_, Core> {
        self.core.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Expires whatever is due. The server calls this periodically; every request also does.
    pub fn tick(&self) {
        let mut core = self.lock();
        core.expire();
        let now = core.clock.now();
        if now.saturating_sub(core.polled) >= core.settings.poll_every {
            core.polled = now;
            core.refresh();
        }
        core.keep_drafts();
    }

    /// Compares every open document with the disk now.
    pub fn refresh(&self) {
        let mut core = self.lock();
        core.refresh();
        core.keep_drafts();
    }

    /// Handles one request body. Blocking: it may read and write files.
    pub fn handle(&self, principal: Principal, key: Option<&str>, body: &[u8]) -> Reply {
        let plans = key
            .zip(saving(body))
            .and_then(|(key, request)| self.lock().plan(key, request));
        let Some(plans) = plans else {
            let mut core = self.lock();
            let reply = core.handle(principal, key, body);
            core.keep_drafts();
            return reply;
        };
        let prepared = plans.prepare();
        let mut core = self.lock();
        core.prepared = prepared;
        let reply = core.handle(principal, key, body);
        core.keep_drafts();
        let unused = std::mem::take(&mut core.prepared);
        drop(core);
        plans.discard(unused);
        reply
    }

    pub fn check(&self, principal: Principal, key: &str) -> Outcome<()> {
        self.lock().authenticate(principal, Some(key)).map(|_| ())
    }

    /// Registers an event stream and returns the snapshot it starts from. Both happen under the
    /// lock, so no event falls between them.
    pub fn subscribe(
        &self,
        principal: Principal,
        key: &str,
    ) -> Outcome<(String, Arc<str>, broadcast::Receiver<Arc<str>>)> {
        let mut core = self.lock();
        core.expire();
        let actor = core.authenticate(principal, Some(key))?;
        core.connection(&actor.id, 1);
        let (snapshot, events) = (core.snapshot(), core.events.subscribe());
        if actor.kind == SessionKind::Tool {
            // It gets what is asked from here on.
            core.look_at_all_types();
        }
        Ok((actor.id, snapshot, events))
    }

    /// A fresh starting point for a stream that fell behind.
    pub fn resubscribe(&self) -> (Arc<str>, broadcast::Receiver<Arc<str>>) {
        let core = self.lock();
        (core.snapshot(), core.events.subscribe())
    }

    pub fn disconnect(&self, session: &str) {
        self.lock().connection(session, -1);
    }
}

fn recovery_view(recovery: &Recovery) -> Vec<Value> {
    recovery
        .iter()
        .map(|(path, result)| json!({ "path": path, "result": result }))
        .collect()
}

fn session_invalid() -> Failure {
    Failure::new(
        Code::SessionInvalid,
        "The session is unknown or has expired. Open a new one.",
    )
}

impl Core {
    pub(crate) fn emit(&mut self, event: &str, data: Value) {
        self.seq += 1;
        let message = json!({
            "type": "event",
            "epoch": self.epoch,
            "seq": self.seq,
            "event": event,
            "data": data,
        });
        // An error only means that nobody is subscribed.
        let _ = self.events.send(message.to_string().into());
    }

    fn state(&self) -> Value {
        json!({
            "sessions": self.sessions.iter().map(|s| s.view()).collect::<Vec<_>>(),
            "documents": self.documents.values().map(|d| d.view()).collect::<Vec<_>>(),
            "leases": self.leases.iter().map(|l| self.lease_view(l)).collect::<Vec<_>>(),
            "tasks": self.tasks.views(),
            "history": self.history.view(),
            "diagnostics": self.report_views(),
            "selections": self.selections.views(),
            "policy": { "execution": self.settings.execution },
            "recovery": self.recovery.as_ref().map(recovery_view),
        })
    }

    fn snapshot(&self) -> Arc<str> {
        json!({
            "type": "snapshot",
            "epoch": self.epoch,
            "seq": self.seq,
            "state": self.state(),
        })
        .to_string()
        .into()
    }

    fn connection(&mut self, id: &str, change: i32) {
        let now = self.clock.now();
        let Some(session) = self.sessions.get_mut(id) else {
            return;
        };
        session.connections = session.connections.saturating_add_signed(change);
        session.streamed |= change > 0;
        session.last_seen = now;
        let view = session.view();
        self.emit("session.changed", json!({ "session": view }));
        self.look_after_drafts();
    }

    /// Finishes an interrupted write, if there is one. Until that works, its files are closed
    /// to every request.
    pub(crate) fn recover(&mut self) {
        if let Some(record) = &self.interrupted {
            match self.journal.recover(&*self.disk, &self.workspace, record) {
                Ok(recovery) => {
                    self.interrupted = None;
                    let view = recovery_view(&recovery);
                    self.recovery = Some(recovery);
                    self.emit("recovery.finished", json!({ "files": view }));
                }
                Err(error) => {
                    eprintln!("nox-studio-server: could not recover an interrupted write: {error}");
                    return;
                }
            }
        }
        if !self.restored {
            self.restored = true;
            self.restore_history();
            self.restore_drafts();
        }
    }

    pub(crate) fn expire(&mut self) {
        self.recover();
        let now = self.clock.now();
        for id in self.sessions.lapsed(now, self.settings.session_ttl) {
            self.end_session(&id, "expired");
        }
        for id in self.sessions.idle(now) {
            if !self.tasks.busy(&id) {
                self.end_session(&id, "expired");
            }
        }
        for id in self.sessions.away(now, self.settings.away_grace) {
            self.release_all(&id, "disconnected");
        }
        self.captures.expire(now);
        self.expire_checks();
        self.expire_leases();
        self.settle_missing();
        self.look_after_drafts();
    }

    fn end_session(&mut self, id: &str, reason: &str) {
        if self.sessions.remove(id).is_some() {
            self.emit("session.closed", json!({ "session": id, "reason": reason }));
            self.release_session(id);
            self.withdraw_reports(id);
            self.selections.forget(id);
            self.conditions.forget(id);
        }
    }

    fn authenticate(&mut self, principal: Principal, key: Option<&str>) -> Outcome<Actor> {
        let now = self.clock.now();
        let session = key
            .and_then(|k| self.sessions.by_key(k))
            .ok_or_else(session_invalid)?;
        if principal == Principal::Agent && session.kind != SessionKind::Ai {
            return Err(session_invalid());
        }
        session.last_seen = now;
        Ok(Actor {
            id: session.id.clone(),
            kind: session.kind,
            label: session.label.clone(),
        })
    }

    fn reply(&self, id: Option<String>, outcome: Outcome<Value>) -> Reply {
        let (result, error) = match outcome {
            Ok(value) => (Some(value), None),
            Err(failure) => (None, Some(failure)),
        };
        Reply {
            ok: error.is_none(),
            request_id: id,
            epoch: self.epoch.clone(),
            seq: self.seq,
            result,
            error,
        }
    }

    fn handle(&mut self, principal: Principal, key: Option<&str>, body: &[u8]) -> Reply {
        self.expire();
        let invalid = |message: String| Failure::new(Code::InvalidRequest, message);
        let mut value = match serde_json::from_slice::<Value>(body) {
            Ok(value) => value,
            Err(e) => return self.reply(None, Err(invalid(format!("Invalid JSON: {e}")))),
        };
        // The same request stays the same in any formatting and key order.
        value.sort_all_objects();
        let canonical = value.to_string();
        let given = value["requestId"].as_str().map(str::to_owned);
        let envelope = match serde_json::from_value::<Envelope>(value) {
            Ok(envelope) => envelope,
            Err(e) => return self.reply(given, Err(invalid(format!("Invalid request: {e}")))),
        };
        let id = envelope.request_id;
        if id.is_empty() || id.len() > 128 {
            return self.reply(
                None,
                Err(invalid("requestId must have 1 to 128 bytes.".into())),
            );
        }
        let request = envelope.request;

        if let Request::SessionOpen(params) = request {
            let caller = match principal {
                Principal::User => "user",
                Principal::Agent => "agent",
            };
            return self.once(caller, id, canonical, |core| {
                core.open_session(principal, params)
            });
        }
        // A stored answer is still valid after its session ended.
        if !request.is_read()
            && let Some(key) = key
            && let Some(reply) = self.replayed(key, &id, &canonical)
        {
            return reply;
        }
        let actor = match self.authenticate(principal, key) {
            Ok(actor) => actor,
            Err(failure) => return self.reply(Some(id), Err(failure)),
        };
        if request.is_read() {
            let outcome = self.dispatch(&actor, request);
            return self.reply(Some(id), outcome);
        }
        self.once(key.unwrap_or_default(), id, canonical, |core| {
            core.dispatch(&actor, request)
        })
    }

    fn replayed(&self, caller: &str, id: &str, canonical: &str) -> Option<Reply> {
        match self.replays.find(caller, id, canonical) {
            Replay::New => None,
            Replay::Same(reply) => Some(*reply),
            Replay::Reused => Some(self.reply(
                Some(id.to_owned()),
                Err(Failure::new(
                    Code::RequestIdReused,
                    "This requestId was already used for a different request.",
                )),
            )),
        }
    }

    /// Applies a request unless it was already answered, and stores its answer.
    fn once(
        &mut self,
        caller: &str,
        id: String,
        canonical: String,
        run: impl FnOnce(&mut Self) -> Outcome<Value>,
    ) -> Reply {
        if let Some(reply) = self.replayed(caller, &id, &canonical) {
            return reply;
        }
        let outcome = run(self);
        let reply = self.reply(Some(id.clone()), outcome);
        self.replays.store(caller, id, canonical, reply.clone());
        reply
    }

    fn open_session(&mut self, principal: Principal, params: SessionOpen) -> Outcome<Value> {
        if principal == Principal::Agent && params.kind != SessionKind::Ai {
            return Err(Failure::new(
                Code::Forbidden,
                "The agent token can only open AI sessions.",
            ));
        }
        if params.label.len() > 200 {
            return Err(Failure::new(
                Code::InvalidRequest,
                "The label is longer than 200 bytes.",
            ));
        }
        if params.idle_ms.is_some_and(|idle| idle < 1000) {
            return Err(Failure::new(
                Code::InvalidRequest,
                "idleMs must be at least 1000.",
            ));
        }
        let earlier = params.resume.filter(|_| params.kind == SessionKind::Human);
        let again = earlier.as_ref().and_then(|key| {
            let hash = hashed(key);
            let (id, _) = self.owners.iter().find(|(_, known)| **known == hash)?;
            Some((id.clone(), key.clone()))
        });
        let ttl = self.settings.session_ttl;
        let answer = |session: Value, key: &str| json!({ "session": session, "key": key, "sessionTtlMs": ttl });
        // A page that loads again before it has the answer asks once more, with the same key.
        if let Some((id, key)) = &again
            && let Some(session) = self.sessions.get(id)
        {
            let view = session.view();
            self.claim_drafts(key, id);
            return Ok(answer(view, key));
        }
        let (again, key) = match again {
            Some((id, key)) => (Some(id), key),
            None => {
                let key = secret().map_err(|e| Failure::io("create a session key", &e))?;
                (None, key)
            }
        };
        let now = self.clock.now();
        let session = self.sessions.open(
            again,
            key.clone(),
            params.kind,
            params.label,
            params.idle_ms,
            now,
        );
        let view = session.view();
        let id = session.id.clone();
        self.emit("session.opened", json!({ "session": view.clone() }));
        if let Some(earlier) = &earlier {
            self.claim_drafts(earlier, &id);
        }
        Ok(answer(view, &key))
    }

    fn dispatch(&mut self, actor: &Actor, request: Request) -> Outcome<Value> {
        match request {
            Request::SessionOpen(_) => Err(Failure::new(Code::Internal, "Unreachable request.")),
            Request::SessionClose(_) => {
                self.end_session(&actor.id, "closed");
                Ok(json!({}))
            }
            Request::StateRead(_) => {
                let mut state = self.state();
                // Whose key this is, for a program that got a request with one.
                state["session"] = json!(actor.id);
                Ok(state)
            }
            Request::WorkspaceList(_) => {
                let (files, truncated) = self.workspace.list();
                Ok(json!({ "files": files, "truncated": truncated }))
            }
            Request::CatalogReload(_) => self.reload_catalog(actor),
            Request::DocumentOpen(p) => self.open_document(&p.path),
            Request::DocumentCreate(p) => self.create_document(actor, &p),
            Request::DocumentOverwrite(p) => self.allow_overwrite(actor, &p),
            Request::DocumentRead(p) => self.read_document(&p.document),
            Request::DocumentPreview(p) => self.preview_document(&p),
            Request::DocumentExtract(p) => self.extract(actor, &p),
            Request::DocumentOutline(p) => self.outline(actor, &p),
            Request::DocumentRanges(p) => self.ranges(actor, &p),
            Request::DocumentSave(p) => self.save(actor, p),
            Request::LeaseAcquire(p) => self.acquire(actor, p),
            Request::LeaseRenew(p) => self.renew(actor, p),
            Request::LeaseRelease(p) => self.release(actor, p),
            Request::LeaseDelegate(p) => self.delegate(actor, p),
            Request::LeaseReclaim(p) => self.reclaim(actor, p),
            Request::TaskBegin(p) => self.begin(actor, p),
            Request::TaskApply(p) => self.batch(
                actor,
                TaskBatch {
                    task: p.task,
                    edits: vec![p.edit],
                    from_base: false,
                    dry_run: false,
                    check: false,
                },
            ),
            Request::TaskBatch(p) => self.batch(actor, p),
            Request::TaskUndo(p) => self.undo_steps(actor, &p),
            Request::TaskPreview(p) => self.preview(actor, p),
            Request::TaskRead(p) => self.read_task(&p),
            Request::TaskSubmit(p) => self.submit(actor, p),
            Request::TaskExecutionResolve(p) => self.resolve_execution(actor, &p),
            Request::TaskRun(p) => self.run_task(actor, p),
            Request::TaskAmend(p) => self.amend(actor, p),
            Request::TaskAmendUndo(p) => self.amend_undo(actor, &p),
            Request::TaskAmendRedo(p) => self.amend_redo(actor, &p),
            Request::TaskCommit(p) => self.commit(actor, p),
            Request::TaskRollback(p) => self.rollback(actor, p),
            Request::TaskExpand(p) => self.expand(actor, p),
            Request::TaskResolve(p) => self.resolve(actor, p),
            Request::TaskAttach(p) => self.attach(actor, p),
            Request::TaskAdopt(p) => self.adopt_draft(actor, &p),
            Request::TaskContinue(p) => self.continue_draft(actor, &p),
            Request::TaskRestore(p) => self.restore(actor, &p),
            Request::PreviewReport(p) => self.report(actor, p),
            Request::SelectionPublish(p) => self.select(actor, p),
            Request::ConditionsPublish(p) => self.publish_conditions(actor, p),
            Request::ConditionsRead(p) => self.read_conditions(&p),
            Request::CaptureRequest(p) => self.request_capture(actor, p),
            Request::CaptureResolve(p) => self.resolve_capture(actor, p),
            Request::CaptureRead(p) => self.read_capture(actor, &p),
            Request::CheckRequest(p) => self.request_check(actor, &p),
            Request::CheckFiles(p) => self.check_files(actor, &p),
            Request::CheckResolve(p) => self.resolve_check(actor, p),
            Request::CheckRead(p) => self.read_check(actor, &p),
            Request::HistoryRead(p) => self.read_history(&p),
            Request::HistoryFollow(p) => self.follow(actor, p),
            Request::HistoryUndo(p) => self.travel(actor, p, Direction::Undo),
            Request::HistoryRedo(p) => self.travel(actor, p, Direction::Redo),
        }
    }

    /// Takes over a new version of the catalog. The IDs of nodes do not depend on it, so edits that
    /// are on their way still mean the same nodes.
    fn reload_catalog(&mut self, actor: &Actor) -> Outcome<Value> {
        if actor.kind != SessionKind::Tool {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the development server replaces the catalog.",
            ));
        }
        let invalid = |message: String| Failure::new(Code::InvalidRequest, message);
        let path = (self.settings.catalog.as_ref())
            .ok_or_else(|| invalid("The server was started without a catalog.".into()))?;
        let text =
            std::fs::read_to_string(path).map_err(|e| Failure::io("read the catalog", &e))?;
        let engine = guarded(|| self.engine.with_catalog(&text))?.map_err(invalid)?;
        self.engine = engine;
        self.models = Models::default();
        self.emit("catalog.changed", json!({}));
        Ok(json!({}))
    }

    fn save(&mut self, actor: &Actor, params: DocumentSave) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "AI sessions edit through a task.",
            ));
        }
        self.sync(&params.document)?;
        let grant = LeaseGrant {
            document: params.document.clone(),
            token: params.token,
        };
        if let Err(failure) = self.leases.check(&actor.id, &grant) {
            if failure.code == Code::LeaseStale {
                // A save outside renews the token. Whoever noticed it first, this request or the
                // one that watches the files, the reason is that the content changed.
                self.expect(&params.document, &params.base_revision)?;
            }
            return Err(failure);
        }
        self.expect_idle(&params.document)?;
        let written = self.write(
            vec![Change {
                document: params.document.clone(),
                base_revision: params.base_revision,
                after: params.source,
            }],
            json!({ "kind": "save", "session": actor.id }),
            actor,
        )?;
        let entry = history::Entry::new(
            "Save".into(),
            None,
            actor.clone(),
            actor.id.clone(),
            Vec::new(),
            written,
        );
        let entry = self.remember(entry, None);
        let revision = &self.document(&params.document)?.revision;
        Ok(json!({
            "document": params.document,
            "revision": revision,
            "changed": entry.is_some(),
            "entry": entry,
        }))
    }
}
