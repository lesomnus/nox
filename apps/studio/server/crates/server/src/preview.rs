//! The working document: what the preview shows, and what went wrong when it was shown.
//!
//! The working content of a document is the draft of the open task on it, or else the content on
//! disk. There is at most one open task per document, so clients do not have to choose. Code that
//! an AI session wrote is not part of it until it may run.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::engine_api::{Diagnostic, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::{DocumentPreview, PreviewReport, SessionKind, Stage};
use crate::studio::{Actor, Core};
use crate::tasks::Execution;

const DIAGNOSTIC_LIMIT: usize = 20;
const MESSAGE_LIMIT: usize = 4_000;

pub(crate) struct Working<'a> {
    pub revision: &'a str,
    pub source: &'a str,
    pub task: Option<(&'a str, u64)>,
    /// The revision of a draft that may not run, so that this is an earlier version.
    pub withheld: Option<(&'a str, Execution)>,
}

/// What one session found when it ran a revision.
struct Report {
    document: String,
    revision: String,
    session: String,
    stage: Stage,
    diagnostics: Vec<Diagnostic>,
}

impl Report {
    fn view(&self) -> Value {
        json!({
            "document": self.document,
            "revision": self.revision,
            "session": self.session,
            "stage": self.stage,
            "diagnostics": self.diagnostics,
        })
    }
}

#[derive(Default)]
pub struct Reports {
    open: Vec<Report>,
    /// The revision of each document that a browser has rendered last without an error.
    ran: BTreeMap<String, String>,
}

impl Core {
    pub(crate) fn working(&self, id: &str) -> Outcome<Working<'_>> {
        if let Some(working) = self.tasks.working(id) {
            return Ok(working);
        }
        let document = self.document(id)?;
        Ok(Working {
            revision: &document.revision,
            source: &document.source,
            task: None,
            withheld: None,
        })
    }

    /// The working content as the development server should run it.
    pub(crate) fn preview_document(&mut self, params: &DocumentPreview) -> Outcome<Value> {
        let id = &params.document;
        self.sync(id)?;
        let path = &self.document(id)?.relative;
        let working = self.working(id)?;
        if params
            .revision
            .as_ref()
            .is_some_and(|r| r != working.revision)
        {
            return Err(Failure::new(
                Code::RevisionConflict,
                "The working document has another revision now.",
            )
            .with(json!({ "document": id, "revision": working.revision })));
        }
        let code = guarded(|| self.engine.preview(working.source, path))?;
        let diagnostics = guarded(|| self.engine.diagnose(working.source, path))?;
        let at = (working.source, path.as_str());
        let beside = match working.task {
            Some((task, _)) => self.beside(at, self.tasks.get(task)?.changed())?,
            None => self.beside(at, [])?,
        };
        Ok(json!({
            "document": id,
            "path": path,
            "revision": working.revision,
            "savedRevision": self.document(id)?.revision,
            "task": working.task.map(|(task, _)| task),
            "step": working.task.map(|(_, step)| step),
            "withheld": working.withheld.map(|(revision, execution)| json!({
                "revision": revision,
                "execution": execution,
            })),
            "ran": self.reports.ran.get(id).is_some_and(|r| r == working.revision),
            "source": working.source,
            "code": code,
            "model": self.model_beside(beside.as_ref(), working.source, path)?,
            "diagnostics": diagnostics,
        }))
    }

    /// Stores what a session found when it ran the working content, and tells everyone.
    pub(crate) fn report(&mut self, actor: &Actor, params: PreviewReport) -> Outcome<Value> {
        if params.diagnostics.len() > DIAGNOSTIC_LIMIT
            || params
                .diagnostics
                .iter()
                .any(|d| d.message.len() > MESSAGE_LIMIT)
        {
            return Err(Failure::new(
                Code::InvalidRequest,
                "Report at most 20 diagnostics of up to 4000 bytes each.",
            ));
        }
        let current = self.working(&params.document)?.revision;
        if current != params.revision {
            return Err(Failure::new(
                Code::RevisionConflict,
                "The report is about another revision than the working document.",
            )
            .with(json!({ "document": params.document, "revision": current })));
        }
        if params.stage == Stage::Render && actor.kind == SessionKind::Human {
            let (document, revision) = (params.document.clone(), params.revision.clone());
            if params.diagnostics.is_empty() {
                self.reports.ran.insert(document, revision);
            } else {
                self.reports.ran.remove(&document);
            }
        }
        let mut reports = std::mem::take(&mut self.reports.open);
        reports.retain(|r| r.document != params.document || r.revision == params.revision);
        let earlier = reports.iter().position(|r| {
            r.document == params.document && r.session == actor.id && r.stage == params.stage
        });
        let before = earlier.map(|index| reports.remove(index).diagnostics);
        let changed = before.unwrap_or_default() != params.diagnostics;
        let report = Report {
            document: params.document,
            revision: params.revision,
            session: actor.id.clone(),
            stage: params.stage,
            diagnostics: params.diagnostics,
        };
        let view = report.view();
        if !report.diagnostics.is_empty() {
            reports.push(report);
        }
        self.reports.open = reports;
        if changed {
            self.emit("preview.reported", view);
        }
        Ok(json!({}))
    }

    /// Reports about content that is still being worked on.
    pub(crate) fn report_views(&self) -> Vec<Value> {
        self.reports
            .open
            .iter()
            .filter(|r| {
                self.working(&r.document)
                    .is_ok_and(|w| w.revision == r.revision)
            })
            .map(Report::view)
            .collect()
    }

    /// Nobody could withdraw the reports of a session that ended.
    pub(crate) fn withdraw_reports(&mut self, session: &str) {
        let (ended, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut self.reports.open)
            .into_iter()
            .partition(|r| r.session == session);
        self.reports.open = kept;
        for mut report in ended {
            report.diagnostics.clear();
            self.emit("preview.reported", report.view());
        }
    }
}
