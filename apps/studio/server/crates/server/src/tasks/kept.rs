//! Drafts that wait for a person outlive the server.
//!
//! `drafts.json` in the state directory has every submitted task and what is left of cancelled
//! ones. A later run opens them again, on the file as it is then. The sessions of the earlier run
//! are gone, so a window says which one it was, or takes over a draft that nobody answers for.

use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{Execution, State, Task, Tasks};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::{SessionKind, TaskAdopt, TaskContinue};
use crate::sessions::hashed;
use crate::studio::{Actor, Core};

const VERSION: u32 = 1;
/// Steps by hand hold a whole version each. With more than this they are kept as one.
const STEPS_LIMIT: usize = 4 * 1024 * 1024;

#[derive(Serialize)]
struct Written<'a> {
    version: u32,
    tasks: Vec<Entry<&'a Task>>,
}
#[derive(Deserialize)]
struct Read {
    version: u32,
    tasks: Vec<Entry<Task>>,
}
#[derive(Serialize, Deserialize)]
struct Entry<T> {
    /// The paths of its documents.
    paths: BTreeMap<String, String>,
    task: T,
}

/// Writes the file when something in it has changed.
pub(crate) struct Keeper {
    path: PathBuf,
    /// What the file is about.
    written: Vec<String>,
}

impl Keeper {
    pub fn new(directory: &Path) -> Self {
        Self {
            path: directory.join("drafts.json"),
            written: Vec::new(),
        }
    }

    fn write(&self, tasks: Vec<Entry<&Task>>) -> std::io::Result<()> {
        if tasks.is_empty() {
            return match fs::remove_file(&self.path) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            };
        }
        let written = Written {
            version: VERSION,
            tasks,
        };
        let temporary = self.path.with_extension("tmp");
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&temporary)?;
        file.write_all(&serde_json::to_vec(&written)?)?;
        fs::rename(temporary, &self.path)
    }

    /// The drafts of an earlier run. A file that cannot be read is put aside, not written over.
    fn read(&self) -> Vec<Entry<Task>> {
        let Ok(bytes) = fs::read(&self.path) else {
            return Vec::new();
        };
        match serde_json::from_slice::<Read>(&bytes) {
            Ok(read) if read.version == VERSION => read.tasks,
            other => {
                let why = other
                    .err()
                    .map_or("another version".into(), |e| e.to_string());
                let aside = self.path.with_extension("unreadable.json");
                eprintln!(
                    "nox-studio-server: cannot read the drafts, which are now in {}: {why}",
                    aside.display()
                );
                let _ = fs::rename(&self.path, aside);
                Vec::new()
            }
        }
    }
}

fn kept(task: &Task) -> bool {
    task.state == State::Submitted || !task.lost.is_empty()
}

impl Tasks {
    /// Adds a task of an earlier run under its own ID, which the conversations know.
    fn bring_back(&mut self, task: Task) {
        if let Some(number) = Self::number(&task.id) {
            self.issued = self.issued.max(number);
            self.all.insert(number, task);
        }
    }
}

impl Core {
    pub(super) fn key_of(&self, session: &str) -> String {
        let session = self.sessions.get(session);
        session.map_or_else(String::new, |s| hashed(&s.key))
    }

    /// Writes the drafts that wait, if they changed. A failure costs nothing but the drafts after a
    /// restart, so no request fails because of it.
    pub(crate) fn keep_drafts(&mut self) {
        // Those of the last run would be written over.
        if !self.restored {
            return;
        }
        let tasks: Vec<_> = self.tasks.all.values().filter(|t| kept(t)).collect();
        let about: Vec<_> = tasks
            .iter()
            .map(|t| {
                let execution = t.execution() == Execution::Denied;
                format!(
                    "{} {} {:?} {execution} {}",
                    t.id, t.step, t.state, t.approver
                )
            })
            .collect();
        if about == self.keeper.written {
            return;
        }
        let entries = tasks
            .into_iter()
            .map(|task| Entry {
                paths: task
                    .drafts
                    .keys()
                    .filter_map(|d| Some((d.clone(), self.documents.get(d)?.relative.clone())))
                    .collect(),
                task,
            })
            .collect();
        if let Err(error) = self.keeper.write(entries) {
            eprintln!("nox-studio-server: could not keep the drafts: {error}");
        }
        self.keeper.written = about;
    }

    /// Opens what an earlier run kept.
    pub(crate) fn restore_drafts(&mut self) {
        for Entry { paths, mut task } in self.keeper.read() {
            // Their IDs must not mean anybody else.
            self.sessions.skip_to(&task.actor.id);
            self.sessions.skip_to(&task.approver);
            for lost in task.lost.values() {
                let _ = self.open_document(&lost.path);
            }
            let id = task.id.clone();
            if task.state != State::Submitted {
                self.tasks.bring_back(task);
                continue;
            }
            if task.amended.bytes() > STEPS_LIMIT {
                let commands = task.amended.settle();
                task.commands.extend(commands);
            }
            let mut moved = Vec::new();
            let mut missing = false;
            let mut taken = false;
            for (document, draft) in &mut task.drafts {
                taken |= self.leases.get(document).is_some();
                let path = paths.get(document).map_or("", String::as_str);
                match self
                    .open_document(path)
                    .and_then(|_| self.document(document))
                {
                    Ok(now) if now.revision == draft.base_revision => {}
                    Ok(_) => moved.push(document.clone()),
                    Err(_) => missing = true,
                }
            }
            if missing || taken {
                self.lose(task, &paths);
                continue;
            }
            for (document, draft) in &mut task.drafts {
                draft.token = self.reserve(document, &task.actor.id, &task.approver);
            }
            self.tasks.bring_back(task);
            for document in moved {
                if !self.rebase_drafts(&document).contains(&id) {
                    self.cancel_tasks_on(&document, "external_change", &[]);
                }
            }
        }
    }

    /// A file of the draft is gone or cannot be read.
    fn lose(&mut self, mut task: Task, paths: &BTreeMap<String, String>) {
        let drafts = std::mem::take(&mut task.drafts);
        let path = |document: &str| paths.get(document).cloned().unwrap_or_default();
        task.ended = Some((Execution::NotNeeded, Vec::new()));
        task.state = State::Cancelled;
        task.reason = Some("deleted".into());
        task.lost = drafts
            .iter()
            .filter(|(_, d)| d.revision != d.base_revision)
            .map(|(document, d)| (document.clone(), super::Lost::of(path(document), d)))
            .collect();
        self.tasks.bring_back(task);
    }

    /// Gives the drafts of an earlier session of a window to its present one.
    pub(crate) fn claim_drafts(&mut self, key: &str, session: &str) {
        let key = hashed(key);
        let ids: Vec<_> = self
            .tasks
            .all
            .values()
            .filter(|t| t.approver_keys.contains(&key) && kept(t))
            // A page that is reloaded before it got the answer never knew the session it opened.
            .filter(|t| {
                let present = self.sessions.get(&t.approver);
                present.is_none_or(|s| s.connections == 0)
            })
            .map(|t| t.id.clone())
            .collect();
        for id in ids {
            let _ = self.entrust(&id, session);
        }
    }

    fn entrust(&mut self, id: &str, session: &str) -> Outcome<Value> {
        let key = self.key_of(session);
        let mut leases = Vec::new();
        if let Some(task) = self.tasks.get_mut(id) {
            session.clone_into(&mut task.approver);
            if !task.approver_keys.contains(&key) {
                task.approver_keys.push(key);
            }
            leases.extend(task.drafts.iter().map(|(d, f)| (d.clone(), f.token)));
        }
        for (document, token) in leases {
            self.leases.return_to(&document, token, session);
        }
        self.announce_task(id)
    }

    /// Takes over what a window that is gone would have decided about.
    pub(crate) fn adopt_draft(&mut self, caller: &Actor, params: &TaskAdopt) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        if !self.answers_for(caller, task) {
            return Err(Failure::new(
                Code::Forbidden,
                "The session that began the task is still there.",
            ));
        }
        if !kept(task) {
            return Err(task.closed());
        }
        self.entrust(&params.task, &caller.id)
    }

    /// Puts another AI session in the place of one that is gone, so that it can go on with the
    /// draft. What the task may change stays the same.
    pub(crate) fn continue_draft(
        &mut self,
        caller: &Actor,
        params: &TaskContinue,
    ) -> Outcome<Value> {
        let task = self.tasks.get(&params.task)?;
        if task.approver != caller.id {
            return Err(Failure::new(
                Code::Forbidden,
                "Only the session that began the task can name who goes on with it.",
            ));
        }
        self.intact(&params.task)?;
        let task = self.tasks.get(&params.task)?;
        let next = self.sessions.get(&params.actor);
        let Some(next) = next.filter(|s| s.kind == SessionKind::Ai) else {
            return Err(Failure::new(
                Code::DelegationInvalid,
                "Only an open AI session can go on with a draft.",
            ));
        };
        if task.state != State::Submitted || self.sessions.get(&task.actor.id).is_some() {
            return Err(Failure::new(
                Code::DelegationInvalid,
                "The AI session of this draft is still there.",
            ));
        }
        let actor = Actor {
            id: next.id.clone(),
            kind: next.kind,
            label: next.label.clone(),
        };
        let documents: Vec<_> = task.drafts.keys().cloned().collect();
        let tokens: Vec<_> = documents
            .iter()
            .map(|d| self.reserve(d, &actor.id, &caller.id))
            .collect();
        if let Some(task) = self.tasks.get_mut(&params.task) {
            task.actor = actor;
            for (draft, token) in task.drafts.values_mut().zip(tokens) {
                draft.token = token;
            }
        }
        self.announce_task(&params.task)
    }
}
