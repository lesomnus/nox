//! What the drafts of an AI session can reach, and what the approver agreed to.
//!
//! The engine reads what a draft can do that the file could not. A person has to agree by name to
//! the part that may send something out of the page, or that nobody can tell. This is where that is
//! enforced, whatever client asks.

use std::collections::BTreeSet;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Draft, Task};
use crate::engine_api::{Capability, Reach, guarded, package_of};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::SessionKind;
use crate::studio::{Core, ExecutionPolicy};

/// What one version of a draft can reach.
#[derive(Clone, Default, Serialize, Deserialize)]
pub(super) struct Reached {
    /// The revisions of the base and of the draft that this is about.
    of: (String, String),
    found: Vec<Capability>,
}

impl Reached {
    pub(super) fn grants(&self) -> impl Iterator<Item = &String> {
        self.found.iter().filter_map(|c| c.grant.as_ref())
    }
}

fn is_current(draft: &Draft) -> bool {
    let (base, revision) = &draft.reached.of;
    *base == draft.base_revision && *revision == draft.revision
}

impl Task {
    pub(super) fn is_foreign(&self) -> bool {
        self.actor.kind == SessionKind::Ai
    }

    pub(super) fn capabilities(&self) -> Vec<Value> {
        if self.ended.is_some() {
            return self.reached.clone();
        }
        let of = |(document, draft): (&String, &Draft)| {
            let views = draft.reached.found.iter().map(|c| {
                let mut view = json!(c);
                view["document"] = json!(document);
                view
            });
            views.collect::<Vec<_>>()
        };
        self.drafts.iter().flat_map(of).collect()
    }

    /// The capabilities that a person agreed to by name.
    pub(super) fn agreed(&self) -> Vec<Value> {
        let mut all = self.capabilities();
        all.retain(|c| {
            let grant = c["grant"].as_str();
            grant.is_some_and(|grant| self.acknowledged.contains(grant))
        });
        all
    }

    /// What nobody has agreed to yet.
    pub(super) fn outstanding(&self) -> BTreeSet<&String> {
        let all = self.drafts.values().flat_map(|d| d.reached.grants());
        all.filter(|g| !self.acknowledged.contains(*g)).collect()
    }

    /// Fails unless `given` has everything that nobody has agreed to yet.
    pub(super) fn expect_agreed(&self, given: &[String]) -> Outcome<()> {
        let left: Vec<_> = self
            .outstanding()
            .into_iter()
            .filter(|g| !given.contains(g))
            .collect();
        if left.is_empty() {
            return Ok(());
        }
        let mut what = self.capabilities();
        what.retain(|c| left.iter().any(|g| c["grant"] == **g));
        Err(Failure::new(
            Code::AcknowledgementRequired,
            "This code may send something out of the page. Name what you agree to in `acknowledge`.",
        )
        .with(json!({ "step": self.step, "acknowledge": left, "capabilities": what })))
    }

    pub(super) fn agree(&mut self, given: &[String]) {
        let open = self.outstanding();
        let new: Vec<_> = open
            .into_iter()
            .filter(|g| given.contains(g))
            .cloned()
            .collect();
        self.acknowledged.extend(new);
    }
}

impl Core {
    /// What `after` can reach that `before` could not.
    pub(super) fn reach(&self, before: &str, after: &str, path: &str) -> Outcome<Reached> {
        let mut found = guarded(|| self.engine.capabilities(before, after, path))?;
        for capability in &mut found {
            capability.missing = capability.kind == Reach::Import
                && package_of(&capability.name)
                    .is_some_and(|name| is_missing(self.workspace.root(), path, name));
        }
        let revision = crate::workspace::revision;
        Ok(Reached {
            of: (revision(before), revision(after)),
            found,
        })
    }

    /// Reads again what the drafts of an AI session can reach, where they are not the ones that
    /// were read.
    pub(super) fn assess(&mut self, id: &str) -> Outcome<()> {
        let task = self.tasks.get(id)?;
        if !task.is_foreign() {
            return Ok(());
        }
        let mut read = Vec::new();
        for (document, draft) in task.drafts.iter().filter(|(_, d)| !is_current(d)) {
            let path = &self.document(document)?.relative;
            let reached = self.reach(&draft.base, &draft.source, path)?;
            read.push((document.clone(), reached));
        }
        if let Some(task) = self.tasks.get_mut(id) {
            for (document, reached) in read {
                if let Some(draft) = task.drafts.get_mut(&document) {
                    draft.reached = reached;
                }
            }
        }
        Ok(())
    }

    /// Whether this server lets the code of an AI session run without asking a person.
    pub(super) fn trusts(&self) -> bool {
        self.settings.execution == ExecutionPolicy::TrustedSession
    }
}

/// Whether no `package.json` around a file names a package. Without any there is nothing to say.
fn is_missing(root: &Path, path: &str, name: &str) -> bool {
    let mut any = false;
    let file = root.join(path);
    for directory in file.ancestors().skip(1) {
        let text = std::fs::read_to_string(directory.join("package.json"));
        let Some(package) = text
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        else {
            continue;
        };
        any = true;
        let lists = [
            "dependencies",
            "devDependencies",
            "peerDependencies",
            "optionalDependencies",
        ];
        if package["name"] == name || lists.iter().any(|list| package[*list].get(name).is_some()) {
            return false;
        }
    }
    any
}
