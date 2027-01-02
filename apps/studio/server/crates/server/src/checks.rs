//! Whether the types of a draft are right. The development server has the compiler and the types of
//! the app, so the server gives it the text and keeps the answer until the session has read it.

use std::collections::BTreeMap;
use std::path::{Component, Path};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::{Code, Failure, Outcome};
use crate::protocol::{CheckAsk, CheckResolve, SessionKind, TaskRead, TypeProblem};
use crate::studio::{Actor, Core};

const KEEP_MS: u64 = 60_000;
/// A newer question of the same session takes the place of an older one above this.
const OPEN_LIMIT: usize = 2;
const PROBLEM_LIMIT: usize = 20;
const MESSAGE_LIMIT: usize = 600;

/// One file as the draft has it, and as it was before the task.
pub(crate) struct Checked {
    pub document: String,
    pub source: String,
    pub base: String,
}

struct Check {
    /// The session that reads the answer, if one does.
    actor: Option<String>,
    /// The task that keeps the answer, and which version of its drafts this is about.
    task: Option<(String, String)>,
    asked: u64,
    files: Value,
    answer: Option<Value>,
}

/// What the compiler says about the drafts of a task, for the person who decides about them.
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Types {
    /// The version of the drafts that this is about. See [`version`].
    of: String,
    state: Known,
    count: usize,
    errors: Vec<TypeProblem>,
}

#[derive(Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Known {
    /// There is nobody to ask, or nothing to check with.
    #[default]
    Unknown,
    /// Somebody was asked and gave no answer.
    Failed,
    /// The errors are those of the version before.
    Checking,
    Done,
}

impl Types {
    fn without(of: &str, state: Known) -> Self {
        Self {
            of: of.to_owned(),
            state,
            ..Self::default()
        }
    }

    pub fn view(&self) -> Value {
        json!({ "state": self.state, "count": self.count, "errors": self.errors })
    }
}

fn version(files: &[Checked]) -> String {
    let of = |f: &Checked| {
        let (base, now) = (crate::workspace::revision(&f.base), &f.source);
        format!("{} {base} {}", f.document, crate::workspace::revision(now))
    };
    files.iter().map(of).collect::<Vec<_>>().join("\n")
}

#[derive(Default)]
pub struct Checks {
    open: BTreeMap<u64, Check>,
    issued: u64,
    /// The development server has nothing to check with, so nobody has to wait for it.
    unavailable: bool,
}

impl Checks {
    /// Forgets old checks. Returns the tasks that waited for one.
    fn expire(&mut self, now: u64) -> Vec<(String, String)> {
        let is_old = |c: &Check| now.saturating_sub(c.asked) >= KEEP_MS;
        let old = self.open.values().filter(|c| is_old(c));
        let waited = old.filter(|c| c.answer.is_none());
        let waited = waited.filter_map(|c| c.task.clone()).collect();
        self.open.retain(|_, c| !is_old(c));
        waited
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

/// An error is in a file of the draft, or in another file of the workspace.
fn is_placed(error: &TypeProblem) -> bool {
    match (&error.document, &error.path) {
        (Some(_), None) => true,
        (None, Some(path)) => is_inside(path),
        _ => false,
    }
}

fn is_inside(path: &str) -> bool {
    let mut parts = Path::new(path).components();
    !path.is_empty() && parts.all(|part| matches!(part, Component::Normal(_)))
}

fn cut(text: &str) -> String {
    text.chars().take(MESSAGE_LIMIT).collect()
}

impl Core {
    /// Asks the development server about these files for a session. The answer is also kept with
    /// `task`, if these are its drafts. Null if there is no such server, or nothing to check.
    pub(crate) fn ask_types(
        &mut self,
        actor: &str,
        task: Option<&str>,
        files: &[Checked],
    ) -> Outcome<Value> {
        let is_own = |c: &Check| c.actor.as_deref() == Some(actor);
        let own = self.checks.open.iter().filter(|(_, c)| is_own(c));
        let own: Vec<_> = own.map(|(n, _)| *n).collect();
        for number in own.iter().rev().skip(OPEN_LIMIT - 1) {
            match self.checks.open.get_mut(number) {
                Some(check) if check.task.is_some() && check.answer.is_none() => check.actor = None,
                _ => drop(self.checks.open.remove(number)),
            }
        }
        let task = task.map(|id| (id.to_owned(), version(files)));
        let check = self.open_check(Some(actor), task.clone(), files)?;
        if let Some((id, of)) = task.filter(|_| check.is_string()) {
            self.expect_types(&id, of);
        }
        Ok(check)
    }

    /// The types of a task are those of another version, until the answer is there.
    fn expect_types(&mut self, id: &str, of: String) {
        if let Some(types) = self.tasks.types_of(id) {
            types.of = of;
            types.state = Known::Checking;
        }
    }

    fn open_check(
        &mut self,
        actor: Option<&str>,
        task: Option<(String, String)>,
        files: &[Checked],
    ) -> Outcome<Value> {
        let is_there =
            |s: &crate::sessions::Session| s.kind == SessionKind::Tool && s.connections > 0;
        let files: Vec<_> = files.iter().filter(|f| f.source != f.base).collect();
        if files.is_empty() || self.checks.unavailable || !self.sessions.iter().any(is_there) {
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
        // An older version of the same task does not matter any more, unless a session waits.
        if let Some((id, _)) = &task {
            let is_same = |c: &Check| c.task.as_ref().is_some_and(|(task, _)| task == id);
            self.checks
                .open
                .retain(|_, c| c.actor.is_some() || !is_same(c));
        }
        self.checks.issued += 1;
        let number = self.checks.issued;
        let id = format!("k-{number}");
        // A session waits for its answer. Otherwise the next version may be on its way already.
        let of = task.as_ref().filter(|_| actor.is_none());
        let of = of.map(|(id, _)| id.clone());
        let check = Check {
            actor: actor.map(str::to_owned),
            task,
            asked: self.clock.now(),
            files: json!(views),
            answer: None,
        };
        self.checks.open.insert(number, check);
        self.emit("check.requested", json!({ "check": id, "task": of }));
        Ok(json!(id))
    }

    /// Finds out about the drafts of an AI session as they are, unless that is known or asked.
    pub(crate) fn look_at_types(&mut self, id: &str) {
        let files = self.tasks.checked(id, &BTreeMap::new());
        let of = version(&files);
        let is_asked = |c: &Check| {
            c.answer.is_none() && c.task.as_ref().is_some_and(|(t, v)| t == id && *v == of)
        };
        let asked = self.checks.open.values().any(is_asked);
        let Some(types) = self.tasks.types_of(id) else {
            return;
        };
        let known = match types.state {
            Known::Done | Known::Failed => true,
            Known::Checking => asked,
            Known::Unknown => false,
        };
        if types.of == of && known {
            return;
        }
        if files.iter().all(|f| f.source == f.base) {
            *types = Types::without(&of, Known::Done);
            return;
        }
        let task = Some((id.to_owned(), of.clone()));
        match self.open_check(None, task, &files) {
            Ok(Value::String(_)) => self.expect_types(id, of),
            _ => {
                if let Some(types) = self.tasks.types_of(id) {
                    *types = Types::default();
                }
            }
        }
    }

    /// A development server is there, perhaps again.
    pub(crate) fn look_at_all_types(&mut self) {
        self.checks.unavailable = false;
        for id in self.tasks.foreign() {
            if let Some(types) = self.tasks.types_of(&id)
                && types.state == Known::Failed
            {
                types.state = Known::Unknown;
            }
            self.look_at_types(&id);
        }
    }

    pub(crate) fn expire_checks(&mut self) {
        let now = self.clock.now();
        for (id, of) in self.checks.expire(now) {
            self.keep_types(&id, &of, Types::without(&of, Known::Failed));
        }
    }

    /// Keeps what was found out, unless the drafts have changed since.
    fn keep_types(&mut self, id: &str, of: &str, found: Types) {
        let Some(types) = self.tasks.types_of(id) else {
            return;
        };
        if types.of == of && types.state == Known::Checking {
            *types = found;
            let _ = self.announce_task(id);
        }
    }

    /// Checks the drafts of a task as they are.
    pub(crate) fn request_check(&mut self, actor: &Actor, params: &TaskRead) -> Outcome<Value> {
        self.tasks.approver(&params.task, &actor.id)?;
        let files = self.tasks.checked(&params.task, &BTreeMap::new());
        let check = self.ask_types(&actor.id, Some(&params.task), &files)?;
        Ok(json!({ "check": check }))
    }

    pub(crate) fn check_files(&mut self, actor: &Actor, params: &CheckAsk) -> Outcome<Value> {
        is_tool(actor)?;
        let (_, check) = self.checks.get(&params.check, |_| true)?;
        Ok(json!({ "files": check.files }))
    }

    pub(crate) fn resolve_check(&mut self, actor: &Actor, params: CheckResolve) -> Outcome<Value> {
        is_tool(actor)?;
        self.checks.get(&params.check, |_| true)?;
        if !params.errors.iter().flatten().all(is_placed) {
            let why = "An error needs a document, or else a path in the workspace.";
            return Err(Failure::new(Code::InvalidRequest, why));
        }
        self.checks.unavailable = params.unavailable;
        let (number, check) = self.checks.get(&params.check, |_| true)?;
        let count = params.errors.as_ref().map(Vec::len);
        let none = if params.unavailable {
            Known::Unknown
        } else {
            Known::Failed
        };
        let errors = params.errors.unwrap_or_default().into_iter();
        let errors: Vec<_> = errors
            .take(PROBLEM_LIMIT)
            .map(|e| TypeProblem {
                message: cut(&e.message),
                ..e
            })
            .collect();
        check.answer = Some(match count {
            Some(count) => json!({ "state": "done", "count": count, "errors": errors }),
            None => json!({
                "state": "failed",
                "problem": cut(&params.problem.unwrap_or_default()),
            }),
        });
        let task = check.task.clone();
        if check.actor.is_none() {
            self.checks.open.remove(&number);
        }
        if let Some((id, of)) = task {
            let found = match count {
                Some(count) => Types {
                    of: of.clone(),
                    state: Known::Done,
                    count,
                    errors,
                },
                None => Types::without(&of, none),
            };
            self.keep_types(&id, &of, found);
        }
        Ok(json!({}))
    }

    /// The answer, once.
    pub(crate) fn read_check(&mut self, actor: &Actor, params: &CheckAsk) -> Outcome<Value> {
        let (number, check) = self
            .checks
            .get(&params.check, |c| c.actor.as_ref() == Some(&actor.id))?;
        let Some(answer) = check.answer.take() else {
            return Ok(json!({ "state": "waiting" }));
        };
        self.checks.open.remove(&number);
        Ok(answer)
    }
}
