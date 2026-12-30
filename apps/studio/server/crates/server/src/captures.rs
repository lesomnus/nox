//! Pictures of a screen for an AI session. Only the browser of the person can take them, so the
//! server passes the question on to it and keeps the answer until the session has read it.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::error::{Code, Failure, Outcome};
use crate::protocol::{CaptureRead, CaptureRequest, CaptureResolve, Picture, SessionKind};
use crate::studio::{Actor, Core};

/// An agent that has not read its picture by then does not wait for it.
const KEEP_MS: u64 = 60_000;
const OPEN_LIMIT: usize = 4;
const WIDTHS: std::ops::RangeInclusive<u32> = 160..=2560;
const DATA_LIMIT: usize = 4 * 1024 * 1024;
const REASON_LIMIT: usize = 500;
/// How many files and classes a picture can name, and how long each name is.
const NAMES_LIMIT: usize = 50;
/// The first bytes of every PNG file, in base64.
const PNG: &str = "iVBORw0KGgo";

struct Capture {
    /// Who asked, and who can answer.
    actor: String,
    approver: String,
    asked: u64,
    answer: Option<Value>,
}

#[derive(Default)]
pub struct Captures {
    open: BTreeMap<u64, Capture>,
    issued: u64,
}

impl Captures {
    pub fn expire(&mut self, now: u64) {
        self.open
            .retain(|_, c| now.saturating_sub(c.asked) < KEEP_MS);
    }

    fn get(
        &mut self,
        id: &str,
        session: impl Fn(&Capture) -> bool,
    ) -> Outcome<(u64, &mut Capture)> {
        id.strip_prefix("c-")
            .and_then(|n| n.parse().ok())
            .and_then(|n| Some((n, self.open.get_mut(&n)?)))
            .filter(|(_, c)| session(c))
            .ok_or_else(|| Failure::new(Code::InvalidRequest, "There is no such capture."))
    }
}

fn short(names: &[String]) -> bool {
    names.len() <= NAMES_LIMIT && names.iter().all(|n| n.len() <= REASON_LIMIT)
}

fn is_picture(picture: &Picture) -> bool {
    picture.data.starts_with(PNG)
        && short(&picture.past)
        && short(&picture.bottom)
        && short(&picture.broken)
        && short(&picture.over)
        && short(&picture.outdated)
        && short(&picture.unstyled)
        && picture.data.len() <= DATA_LIMIT
        && picture
            .data
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
}

impl Core {
    pub(crate) fn request_capture(
        &mut self,
        actor: &Actor,
        params: CaptureRequest,
    ) -> Outcome<Value> {
        let approver = self.tasks.approver(&params.task, &actor.id)?;
        if params.width.is_some_and(|w| !WIDTHS.contains(&w)) {
            return Err(Failure::new(
                Code::InvalidRequest,
                "A frame is 160 to 2560 pixels wide.",
            ));
        }
        self.document(&params.document)?;
        let waiting = |c: &&Capture| c.actor == actor.id && c.answer.is_none();
        if self.captures.open.values().filter(waiting).count() >= OPEN_LIMIT {
            return Err(Failure::new(
                Code::InvalidRequest,
                "Too many captures are open.",
            ));
        }
        self.captures.issued += 1;
        let number = self.captures.issued;
        let id = format!("c-{number}");
        self.captures.open.insert(
            number,
            Capture {
                actor: actor.id.clone(),
                approver: approver.clone(),
                asked: self.clock.now(),
                answer: None,
            },
        );
        self.emit(
            "capture.requested",
            json!({
                "capture": id,
                "session": approver,
                "task": params.task,
                "document": params.document,
                "node": params.node,
                "width": params.width,
                "show": params.show,
                "layout": params.layout,
            }),
        );
        Ok(json!({ "capture": id }))
    }

    pub(crate) fn resolve_capture(
        &mut self,
        actor: &Actor,
        params: CaptureResolve,
    ) -> Outcome<Value> {
        let (_, capture) = self.captures.get(&params.capture, |c| {
            c.approver == actor.id && actor.kind == SessionKind::Human
        })?;
        capture.answer = Some(match (params.picture, params.layout, params.problem) {
            (None, Some(layout), None)
                if [&layout.past, &layout.bottom, &layout.broken, &layout.over]
                    .into_iter()
                    .all(|l| short(l)) =>
            {
                json!({ "state": "done", "layout": layout })
            }
            (Some(picture), None, None) if is_picture(&picture) => json!({
                "state": "done",
                "picture": picture,
            }),
            (None, None, Some(problem)) => json!({
                "state": "failed",
                "problem": problem.chars().take(REASON_LIMIT).collect::<String>(),
            }),
            _ => {
                return Err(Failure::new(
                    Code::InvalidRequest,
                    "Send a PNG picture of at most 4 MiB in base64, or a problem.",
                ));
            }
        });
        Ok(json!({}))
    }

    /// The answer, once. After that the server forgets the picture.
    pub(crate) fn read_capture(&mut self, actor: &Actor, params: &CaptureRead) -> Outcome<Value> {
        let (number, capture) = self
            .captures
            .get(&params.capture, |c| c.actor == actor.id)?;
        let Some(answer) = capture.answer.take() else {
            return Ok(json!({ "state": "waiting" }));
        };
        self.captures.open.remove(&number);
        Ok(answer)
    }
}
