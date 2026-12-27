//! Whether the types of a draft are right. The development server has the compiler and the types of
//! the app, so the server gives it the text and keeps the answer until the session has read it.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::error::{Code, Failure, Outcome};
use crate::protocol::{CheckAsk, CheckResolve, SessionKind, TaskRead, TypeProblem};
use crate::studio::{Actor, Core};

const KEEP_MS: u64 = 60_000;
/// A newer question of the same session takes the place of an older one above this.
const OPEN_LIMIT: usize = 4;
const PROBLEM_LIMIT: usize = 20;
const MESSAGE_LIMIT: usize = 600;

/// One file as the draft has it, and as it was before the task.
pub(crate) struct Checked {
    pub document: String,
    pub source: String,
    pub base: String,
}

struct Check {
    actor: String,
    asked: u64,
    files: Value,
    answer: Option<Value>,
}

#[derive(Default)]
pub struct Checks {
    open: BTreeMap<u64, Check>,
    issued: u64,
}

impl Checks {
    pub fn expire(&mut self, now: u64) {
        self.open
            .retain(|_, c| now.saturating_sub(c.asked) < KEEP_MS);
    }

    fn get(&mut self, id: &str, may: impl Fn(&Check) -> bool) -> Outcome<(u64, &mut Check)> {
        id.strip_prefix("k-")
            .and_then(|n| n.parse().ok())
            .and_then(|n| Some((n, self.open.get_mut(&n)?)))
            .filter(|(_, c)| may(c))
            .ok_or_else(|| Failure::new(Code::InvalidRequest, "There is no such check."))
    }
}

fn is_tool(actor: &Actor) -> Outcome<()> {
    if actor.kind == SessionKind::Tool {
        return Ok(());
    }
    Err(Failure::new(
        Code::Forbidden,
        "Only the development server checks types.",
    ))
}

fn cut(text: &str) -> String {
    text.chars().take(MESSAGE_LIMIT).collect()
}

impl Core {
    /// Asks the development server about these files. Null if there is none, or nothing to check.
    pub(crate) fn ask_types(&mut self, actor: &str, files: &[Checked]) -> Outcome<Value> {
        let is_there =
            |s: &crate::sessions::Session| s.kind == SessionKind::Tool && s.connections > 0;
        let files: Vec<_> = files.iter().filter(|f| f.source != f.base).collect();
        if files.is_empty() || !self.sessions.iter().any(is_there) {
            return Ok(Value::Null);
        }
        let mut views = Vec::new();
        for file in files {
            views.push(json!({
                "document": file.document,
                "path": self.document(&file.document)?.relative,
                "source": file.source,
                "base": file.base,
            }));
        }
        let own = self.checks.open.iter().filter(|(_, c)| c.actor == actor);
        let own: Vec<_> = own.map(|(n, _)| *n).collect();
        for number in own.iter().rev().skip(OPEN_LIMIT - 1) {
            self.checks.open.remove(number);
        }
        self.checks.issued += 1;
        let number = self.checks.issued;
        let id = format!("k-{number}");
        let check = Check {
            actor: actor.to_owned(),
            asked: self.clock.now(),
            files: json!(views),
            answer: None,
        };
        self.checks.open.insert(number, check);
        self.emit("check.requested", json!({ "check": id }));
        Ok(json!(id))
    }

    /// Checks the drafts of a task as they are.
    pub(crate) fn request_check(&mut self, actor: &Actor, params: &TaskRead) -> Outcome<Value> {
        self.tasks.approver(&params.task, &actor.id)?;
        let files = self.tasks.checked(&params.task, &BTreeMap::new());
        Ok(json!({ "check": self.ask_types(&actor.id, &files)? }))
    }

    pub(crate) fn check_files(&mut self, actor: &Actor, params: &CheckAsk) -> Outcome<Value> {
        is_tool(actor)?;
        let (_, check) = self.checks.get(&params.check, |_| true)?;
        Ok(json!({ "files": check.files }))
    }

    pub(crate) fn resolve_check(&mut self, actor: &Actor, params: CheckResolve) -> Outcome<Value> {
        is_tool(actor)?;
        let (_, check) = self.checks.get(&params.check, |_| true)?;
        check.answer = Some(match params.errors {
            Some(errors) => json!({
                "state": "done",
                "count": errors.len(),
                "errors": errors.into_iter().take(PROBLEM_LIMIT).map(|e| TypeProblem {
                    message: cut(&e.message),
                    ..e
                }).collect::<Vec<_>>(),
            }),
            None => json!({
                "state": "failed",
                "problem": cut(&params.problem.unwrap_or_default()),
            }),
        });
        Ok(json!({}))
    }

    /// The answer, once.
    pub(crate) fn read_check(&mut self, actor: &Actor, params: &CheckAsk) -> Outcome<Value> {
        let (number, check) = self.checks.get(&params.check, |c| c.actor == actor.id)?;
        let Some(answer) = check.answer.take() else {
            return Ok(json!({ "state": "waiting" }));
        };
        self.checks.open.remove(&number);
        Ok(answer)
    }
}
