//! Wire types. See PROTOCOL.md.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::conditions::Conditions;
use crate::engine_api::{self, Action, CodeAction, Diagnostic, EditCommand, LayerScope, leaves};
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
    #[serde(rename = "workspace.list")]
    WorkspaceList(Empty),
    #[serde(rename = "catalog.reload")]
    CatalogReload(Empty),
    #[serde(rename = "document.open")]
    DocumentOpen(DocumentOpen),
    #[serde(rename = "document.create")]
    DocumentCreate(DocumentCreate),
    #[serde(rename = "document.overwrite")]
    DocumentOverwrite(DocumentOverwrite),
    #[serde(rename = "document.read")]
    DocumentRead(DocumentRead),
    #[serde(rename = "document.preview")]
    DocumentPreview(DocumentPreview),
    #[serde(rename = "document.outline")]
    DocumentOutline(DocumentOutline),
    #[serde(rename = "document.extract")]
    DocumentExtract(DocumentExtract),
    #[serde(rename = "document.ranges")]
    DocumentRanges(DocumentRanges),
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
    #[serde(rename = "task.undo")]
    TaskUndo(TaskUndo),
    #[serde(rename = "task.preview")]
    TaskPreview(TaskPreview),
    #[serde(rename = "task.read")]
    TaskRead(TaskRead),
    #[serde(rename = "task.submit")]
    TaskSubmit(TaskSubmit),
    #[serde(rename = "task.execution.resolve")]
    TaskExecutionResolve(TaskExecutionResolve),
    #[serde(rename = "task.run")]
    TaskRun(TaskRun),
    #[serde(rename = "task.amend")]
    TaskAmend(TaskAmend),
    #[serde(rename = "task.amend.undo")]
    TaskAmendUndo(TaskAmendStep),
    #[serde(rename = "task.amend.redo")]
    TaskAmendRedo(TaskAmendStep),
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
    #[serde(rename = "task.adopt")]
    TaskAdopt(TaskAdopt),
    #[serde(rename = "task.continue")]
    TaskContinue(TaskContinue),
    #[serde(rename = "task.restore")]
    TaskRestore(TaskRestore),
    #[serde(rename = "preview.report")]
    PreviewReport(PreviewReport),
    #[serde(rename = "selection.publish")]
    SelectionPublish(SelectionPublish),
    #[serde(rename = "conditions.publish")]
    ConditionsPublish(ConditionsPublish),
    #[serde(rename = "conditions.read")]
    ConditionsRead(DocumentRead),
    #[serde(rename = "capture.request")]
    CaptureRequest(CaptureRequest),
    #[serde(rename = "capture.resolve")]
    CaptureResolve(CaptureResolve),
    #[serde(rename = "capture.read")]
    CaptureRead(CaptureRead),
    #[serde(rename = "check.request")]
    CheckRequest(TaskRead),
    #[serde(rename = "check.files")]
    CheckFiles(CheckAsk),
    #[serde(rename = "check.resolve")]
    CheckResolve(CheckResolve),
    #[serde(rename = "check.read")]
    CheckRead(CheckAsk),
    #[serde(rename = "history.read")]
    HistoryRead(HistoryRead),
    #[serde(rename = "history.follow")]
    HistoryFollow(HistoryFollow),
    #[serde(rename = "history.undo")]
    HistoryUndo(HistoryStep),
    #[serde(rename = "history.redo")]
    HistoryRedo(HistoryStep),
}

impl Request {
    /// Reads are answered afresh; everything else is stored under its request ID. Pictures are too
    /// large to be stored, and answering twice does no harm.
    pub fn is_read(&self) -> bool {
        matches!(
            self,
            Request::StateRead(_)
                | Request::WorkspaceList(_)
                | Request::DocumentRead(_)
                | Request::DocumentPreview(_)
                | Request::DocumentOutline(_)
                | Request::DocumentExtract(_)
                | Request::DocumentRanges(_)
                | Request::ConditionsRead(_)
                | Request::TaskRead(_)
                | Request::HistoryRead(_)
                | Request::CaptureResolve(_)
                | Request::CaptureRead(_)
                | Request::CheckFiles(_)
                | Request::CheckResolve(_)
                | Request::CheckRead(_)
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
    /// A program that serves the others, such as the development server. It reads and reports,
    /// and nobody is told that it is there.
    Tool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct SessionOpen {
    pub kind: SessionKind,
    pub label: String,
    /// Ends the session after this long without a request or an open task, even while it has an
    /// event stream.
    #[serde(default)]
    pub idle_ms: Option<u64>,
    /// The key of a session of this client that ended, or that an earlier run of the server had.
    /// The new session can undo what that one did, and goes on with its drafts.
    #[serde(default)]
    pub resume: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentOpen {
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentCreate {
    pub path: String,
    pub source: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentOverwrite {
    pub document: String,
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

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentOutline {
    pub document: String,
    /// Read the draft of this task, which only its actor and approver may do this way.
    pub task: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentExtract {
    pub document: String,
    /// The version that the IDs are from.
    pub revision: String,
    pub id: String,
    /// The last of several siblings.
    pub to: Option<String>,
    /// What the component is called.
    pub name: String,
    /// Where the file will be, as in the command. Next to this one if omitted.
    pub module: Option<String>,
    pub scope: Option<LayerScope>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentRanges {
    pub document: String,
    pub task: String,
}

/// What a person has selected, or nothing.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SelectionPublish {
    pub selection: Option<Selection>,
}

/// What applies to the elements of a version under a condition only.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConditionsPublish {
    pub document: String,
    pub revision: String,
    pub nodes: Conditions,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub document: String,
    /// The revision of the working content that the node ID comes from.
    pub revision: String,
    /// Omitted: the screen as a whole.
    pub node: Option<String>,
    /// More nodes that are selected with it.
    #[serde(default)]
    pub others: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureRequest {
    pub task: String,
    pub document: String,
    /// A node of the working revision. The whole screen if there is none.
    pub node: Option<String>,
    /// How wide the frame is. The person's own frame decides if there is none.
    pub width: Option<u32>,
    /// A node that is or is in something closed, such as a dialog, to open for the picture.
    pub show: Option<String>,
    /// Only what the page can tell about its layout, without a picture.
    #[serde(default)]
    pub layout: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureResolve {
    pub capture: String,
    pub picture: Option<Picture>,
    pub layout: Option<Layout>,
    /// Why there is no picture.
    pub problem: Option<String>,
}

/// The layers with a problem that a page can find by itself.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Layout {
    pub revision: String,
    /// The width of the frame.
    pub frame: u32,
    /// See `Picture`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub past: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bottom: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub broken: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub over: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Picture {
    /// A PNG file in base64.
    pub data: String,
    pub width: u32,
    pub height: u32,
    /// The revision that was on the canvas.
    pub revision: String,
    /// The width of the frame.
    pub frame: u32,
    /// The screen goes on below the picture.
    pub cut: bool,
    /// Layers that go on past the right edge of the frame, where they are cut off.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub past: Vec<String>,
    /// Layers that go on past the bottom of a page that does not scroll.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bottom: Vec<String>,
    /// Layers with a word that goes on in the next line.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub broken: Vec<String>,
    /// Layers that are larger than the room that the layer around them has.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub over: Vec<String>,
    /// Files of the screen that the picture has in another version than the task.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outdated: Vec<String>,
    /// Classes that the task brought and that no style sheet of the screen has a rule for.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unstyled: Vec<String>,
    /// The person used the app before, which keeps its state, such as typed text.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub used: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureRead {
    pub capture: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckAsk {
    pub check: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckResolve {
    pub check: String,
    /// What the draft has and its base had not.
    pub errors: Option<Vec<TypeProblem>>,
    /// Why there is no answer.
    pub problem: Option<String>,
    /// There is nothing to check with.
    #[serde(default)]
    pub unavailable: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TypeProblem {
    /// A file of the draft.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document: Option<String>,
    /// Or another file that the draft breaks, which may have no document.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Starts at 1.
    pub line: u32,
    pub message: String,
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

/// The design commands, by their `type`. None of them contains code.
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
    Extract,
    Expose,
}

/// Kinds of code a task may write.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CodeKind {
    /// Elements, attributes and the expressions inside of them.
    Jsx,
    /// State, handlers and everything else in a declaration.
    Logic,
}

/// One document, or named parts of it. Without any names it is the whole file.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub document: String,
    /// Names of top-level components.
    pub components: Option<Vec<String>>,
    /// Functions, or handlers such as `ProfileCard.toggleFollow`.
    pub functions: Option<Vec<String>>,
    /// Components of which only the JSX may change.
    pub jsx: Option<Vec<String>>,
}

impl Target {
    pub fn whole(document: &str) -> Self {
        Self {
            document: document.to_owned(),
            components: None,
            functions: None,
            jsx: None,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskBegin {
    pub summary: String,
    /// All that is asked of an AI session, if the summary is only the start of it.
    pub request: Option<String>,
    /// What the page knows about the request and the person did not write.
    pub context: Option<String>,
    /// The session that will work on the task. Omitted: the caller.
    pub actor: Option<String>,
    pub targets: Vec<Target>,
    #[serde(default)]
    pub operations: Vec<Operation>,
    #[serde(default)]
    pub code: Vec<CodeKind>,
    /// Modules whose imports may change, by exact specifier. `*` allows every module.
    #[serde(default)]
    pub imports: Vec<String>,
    /// The approver commits the result, not the actor.
    #[serde(default)]
    pub review: bool,
    pub leases: Vec<LeaseGrant>,
    #[serde(default)]
    pub settle: Settle,
}

/// A design or code command with the document it is for.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Edit {
    pub document: String,
    /// The revision of the draft, before the request, that the node IDs refer to.
    pub revision: String,
    #[serde(flatten, deserialize_with = "engine_api::edit")]
    pub command: EditCommand,
}

impl Edit {
    /// The kinds of design command in this edit. Code commands have none.
    pub fn operations(&self) -> Vec<Operation> {
        match &self.command {
            EditCommand::Design(command) => leaves(&command.action)
                .into_iter()
                .filter_map(Operation::of)
                .collect(),
            EditCommand::Code(_) => Vec::new(),
        }
    }

    pub fn code(&self) -> Option<&CodeAction> {
        match &self.command {
            EditCommand::Design(_) => None,
            EditCommand::Code(command) => Some(&command.action),
        }
    }

    /// How many commands it stands for.
    pub fn size(&self) -> usize {
        match &self.command {
            EditCommand::Design(command) => leaves(&command.action).len(),
            EditCommand::Code(_) => 1,
        }
    }
}

impl Operation {
    /// What a command does, or none for one that is not an edit by itself.
    fn of(action: &Action) -> Option<Self> {
        Some(match action {
            Action::Set { .. }
            | Action::Class { .. }
            | Action::List { .. }
            | Action::Renumber { .. }
            | Action::Rule { .. } => Self::Set,
            Action::Unset { .. } => Self::Unset,
            Action::Insert { .. } => Self::Insert,
            Action::Move { .. } => Self::Move,
            Action::Reparent { .. } => Self::Reparent,
            Action::Wrap { .. } => Self::Wrap,
            Action::Unwrap { .. } => Self::Unwrap,
            Action::Retag { .. } => Self::Retag,
            Action::Paste { .. } => Self::Paste,
            Action::Duplicate { .. } => Self::Duplicate,
            Action::Remove { .. } => Self::Remove,
            Action::Extract { .. } => Self::Extract,
            Action::Expose { .. } => Self::Expose,
            Action::Batch { .. } | Action::Undo | Action::Redo => return None,
        })
    }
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
    /// Checks the edits and tells what they would do. Nothing changes.
    #[serde(default)]
    pub dry_run: bool,
    /// Has the types of the result checked, for `check.read`.
    #[serde(default)]
    pub check: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskUndo {
    pub task: String,
    /// How many of the last batches of the actor to take back.
    pub steps: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskPreview {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskRead {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskSubmit {
    pub task: String,
    pub step: u64,
    /// What the actor wants the approver to know.
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskExecutionResolve {
    pub task: String,
    /// The step the answer is about.
    pub step: u64,
    pub approve: bool,
    /// The `grant` of every capability that the person agreed to by name.
    #[serde(default)]
    pub acknowledge: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskCommit {
    pub task: String,
    pub step: u64,
    /// The answer to the last batch showed the step to the person, so it needs no preview.
    #[serde(default)]
    pub shown: bool,
    /// As in `TaskExecutionResolve`.
    #[serde(default)]
    pub acknowledge: Vec<String>,
}

/// One change of a person from the lease to the file.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskRun {
    pub summary: String,
    pub edits: Vec<Edit>,
    /// The history entry that this change completes, so that one undo takes both back.
    #[serde(default)]
    pub extend: Option<String>,
    /// A file that the change needs. It is there only as long as the change is.
    #[serde(default)]
    pub create: Option<NewFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewFile {
    pub path: String,
    pub source: String,
}

/// Edits of the approver in one file of a submitted draft.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskAmend {
    pub task: String,
    pub summary: String,
    pub edits: Vec<Edit>,
    /// Requests with the same name are positions of one drag. Each replaces the one before, and
    /// its revision and node IDs are those from before the drag.
    pub gesture: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskAmendStep {
    pub task: String,
    /// Only take back this drag, if it is the last step.
    pub gesture: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskRollback {
    pub task: String,
    /// A person discards the draft of an AI session that another window answers for.
    #[serde(default)]
    pub force: bool,
    /// The answer of an AI session that had nothing to change.
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskExpand {
    pub task: String,
    #[serde(default)]
    pub targets: Vec<Target>,
    #[serde(default)]
    pub operations: Vec<Operation>,
    #[serde(default)]
    pub code: Vec<CodeKind>,
    #[serde(default)]
    pub imports: Vec<String>,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskResolve {
    pub task: String,
    pub expansion: String,
    pub approve: bool,
    /// Leases of the approver for documents the request adds. They move to the actor and the
    /// documents join the task in the same step.
    #[serde(default)]
    pub leases: Vec<LeaseGrant>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskAttach {
    pub task: String,
    pub leases: Vec<LeaseGrant>,
}

/// Takes over a draft whose approver is gone.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskAdopt {
    pub task: String,
}

/// Lets another AI session go on with a submitted draft whose own one is gone.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskContinue {
    pub task: String,
    pub actor: String,
    /// What the person asks for next.
    pub request: Option<String>,
    /// As for `task.begin`. It takes the place of what was there.
    pub context: Option<String>,
}

/// Brings back what still fits of a cancelled task, as a draft for the file as it is now.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskRestore {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryRead {
    pub entry: String,
}

/// Counts the steps in `documents` as steps of `document`: a screen and its style sheets.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryFollow {
    pub document: String,
    pub documents: BTreeSet<String>,
}

/// Without `entry`, the latest entry of the caller that can be undone or redone, optionally only
/// among those that changed `document` or what the caller follows with it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryStep {
    pub entry: Option<String>,
    pub document: Option<String>,
    pub leases: Vec<LeaseGrant>,
    /// Apply it although somebody else has changed the same nodes since.
    #[serde(default)]
    pub force: bool,
    /// What becomes of a file that came with the entry and that somebody changed since. Without it,
    /// undo refuses.
    #[serde(default)]
    pub changed: Option<ChangedFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChangedFile {
    /// Its content goes back into the file that it came from.
    BringBack,
    /// It stays as it is, next to the file from before.
    Keep,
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
