//! Wire types. See PROTOCOL.md.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::engine_api::{self, DesignCommand, Diagnostic};
use crate::error::Failure;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub request_id: String,
    #[serde(flatten)]
    pub request: Request,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", content = "params")]
pub enum Request {
    #[serde(rename = "session.open")]
    SessionOpen(SessionOpen),
    #[serde(rename = "session.close")]
    SessionClose(Empty),
    #[serde(rename = "state.read")]
    StateRead(Empty),
    #[serde(rename = "document.open")]
    DocumentOpen(DocumentOpen),
    #[serde(rename = "document.read")]
    DocumentRead(DocumentRead),
    #[serde(rename = "document.preview")]
    DocumentPreview(DocumentPreview),
    #[serde(rename = "document.save")]
    DocumentSave(DocumentSave),
    #[serde(rename = "lease.acquire")]
    LeaseAcquire(LeaseAcquire),
    #[serde(rename = "lease.renew")]
    LeaseRenew(LeaseRenew),
    #[serde(rename = "lease.release")]
    LeaseRelease(LeaseRelease),
    #[serde(rename = "lease.delegate")]
    LeaseDelegate(LeaseDelegate),
    #[serde(rename = "lease.reclaim")]
    LeaseReclaim(LeaseReclaim),
    #[serde(rename = "task.begin")]
    TaskBegin(TaskBegin),
    #[serde(rename = "task.apply")]
    TaskApply(TaskApply),
    #[serde(rename = "task.batch")]
    TaskBatch(TaskBatch),
    #[serde(rename = "task.preview")]
    TaskPreview(TaskPreview),
    #[serde(rename = "task.commit")]
    TaskCommit(TaskCommit),
    #[serde(rename = "task.rollback")]
    TaskRollback(TaskRollback),
    #[serde(rename = "task.expand")]
    TaskExpand(TaskExpand),
    #[serde(rename = "task.resolve")]
    TaskResolve(TaskResolve),
    #[serde(rename = "task.attach")]
    TaskAttach(TaskAttach),
    #[serde(rename = "preview.report")]
    PreviewReport(PreviewReport),
    #[serde(rename = "history.read")]
    HistoryRead(HistoryRead),
    #[serde(rename = "history.undo")]
    HistoryUndo(HistoryStep),
    #[serde(rename = "history.redo")]
    HistoryRedo(HistoryStep),
}

impl Request {
    /// Reads are answered afresh; everything else is stored under its request ID.
    pub fn is_read(&self) -> bool {
        matches!(
            self,
            Request::StateRead(_)
                | Request::DocumentRead(_)
                | Request::DocumentPreview(_)
                | Request::HistoryRead(_)
        )
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Empty {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionKind {
    Human,
    Ai,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionOpen {
    pub kind: SessionKind,
    pub label: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentOpen {
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentRead {
    pub document: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentPreview {
    pub document: String,
    /// Fail if the working content has another revision.
    pub revision: Option<String>,
}

/// Where running a document failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    /// The development server could not turn it into a module.
    Transform,
    /// The module or its component threw an error in a browser.
    Render,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PreviewReport {
    pub document: String,
    pub revision: String,
    pub stage: Stage,
    /// Empty when the problem is gone.
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DocumentSave {
    pub document: String,
    pub token: u64,
    pub base_revision: String,
    pub source: String,
}

/// A lease as its holder knows it.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeaseGrant {
    pub document: String,
    pub token: u64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LeaseAcquire {
    pub documents: Vec<String>,
    pub ttl_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LeaseRenew {
    pub leases: Vec<LeaseGrant>,
    pub ttl_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeaseRelease {
    pub leases: Vec<LeaseGrant>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LeaseDelegate {
    pub leases: Vec<LeaseGrant>,
    pub to: String,
    pub ttl_ms: Option<u64>,
    #[serde(default)]
    pub settle: Settle,
}

/// What happens to the delegating session's own unfinished tasks on the documents.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Settle {
    #[default]
    Commit,
    Rollback,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeaseReclaim {
    pub documents: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Operation {
    Set,
    Unset,
    Insert,
    Move,
    Reparent,
    Wrap,
    Unwrap,
    Retag,
    Paste,
    Duplicate,
    Remove,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub document: String,
    /// Names of top-level components. Omitted: the whole file.
    pub components: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskBegin {
    pub summary: String,
    /// The session that will work on the task. Omitted: the caller.
    pub actor: Option<String>,
    pub targets: Vec<Target>,
    pub operations: Vec<Operation>,
    pub leases: Vec<LeaseGrant>,
    #[serde(default)]
    pub settle: Settle,
}

/// A `Command` of the catalog with the document it is for.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Edit {
    pub document: String,
    /// The revision of the draft, before the request, that the node IDs refer to.
    pub revision: String,
    #[serde(flatten, deserialize_with = "engine_api::edit")]
    pub command: DesignCommand,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskApply {
    pub task: String,
    pub edit: Edit,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TaskBatch {
    pub task: String,
    pub edits: Vec<Edit>,
    /// The edits replace what the task did to their documents so far, and their revisions and
    /// node IDs are those of the content the task started from.
    #[serde(default)]
    pub from_base: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskPreview {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskCommit {
    pub task: String,
    pub step: u64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskRollback {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskExpand {
    pub task: String,
    #[serde(default)]
    pub targets: Vec<Target>,
    #[serde(default)]
    pub operations: Vec<Operation>,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskResolve {
    pub task: String,
    pub expansion: String,
    pub approve: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskAttach {
    pub task: String,
    pub leases: Vec<LeaseGrant>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryRead {
    pub entry: String,
}

/// Without `entry`, the latest entry that can be undone or redone, optionally only among those
/// that changed `document`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryStep {
    pub entry: Option<String>,
    pub document: Option<String>,
    pub leases: Vec<LeaseGrant>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub ok: bool,
    /// Null when the request was refused before its ID could be read.
    pub request_id: Option<String>,
    pub epoch: String,
    /// The last event sequence number the server had issued when it finished the request.
    pub seq: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<Failure>,
}
