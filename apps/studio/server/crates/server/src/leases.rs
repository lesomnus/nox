//! Exclusive, expiring edit rights: at most one session may change a document at a time.
//!
//! Every change of hands issues a new token from one increasing counter. A write names the token
//! it was prepared under, so a delayed request from an earlier holder is recognized even if the
//! same session holds the lease again.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::error::{Code, Failure, Outcome};
use crate::protocol::{
    LeaseAcquire, LeaseDelegate, LeaseGrant, LeaseReclaim, LeaseRelease, LeaseRenew, SessionKind,
};
use crate::studio::{Actor, Core};

const TTL_RANGE: std::ops::RangeInclusive<u64> = 1_000..=300_000;

#[derive(Debug, Clone)]
pub struct Lease {
    pub document: String,
    pub token: u64,
    pub owner: String,
    /// The session that delegated the lease and gets it back.
    pub origin: Option<String>,
    pub ttl: u64,
    pub expires_at: u64,
}

#[derive(Default)]
pub struct Leases {
    held: BTreeMap<String, Lease>,
    issued: u64,
}

impl Leases {
    fn token(&mut self) -> u64 {
        self.issued += 1;
        self.issued
    }

    pub fn get(&self, document: &str) -> Option<&Lease> {
        self.held.get(document)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Lease> {
        self.held.values()
    }

    fn put(&mut self, document: &str, owner: &str, origin: Option<String>, ttl: u64, now: u64) {
        let lease = Lease {
            document: document.to_owned(),
            token: self.token(),
            owner: owner.to_owned(),
            origin,
            ttl,
            expires_at: now.saturating_add(ttl),
        };
        self.held.insert(lease.document.clone(), lease);
    }

    /// Moves the end of a holding, if it is still the current one.
    pub fn extend(&mut self, document: &str, token: u64, expires_at: u64) {
        if let Some(lease) = self.held.get_mut(document)
            && lease.token == token
        {
            lease.expires_at = lease.expires_at.max(expires_at);
        }
    }

    /// Changes who gets the document back in the end.
    pub fn return_to(&mut self, document: &str, token: u64, session: &str) {
        if let Some(lease) = self.held.get_mut(document)
            && lease.token == token
        {
            lease.origin = Some(session.to_owned());
        }
    }

    /// The fencing check made before every write.
    pub fn check(&self, session: &str, grant: &LeaseGrant) -> Outcome<&Lease> {
        let details = json!({ "document": grant.document });
        match self.held.get(&grant.document) {
            None => Err(Failure::new(
                Code::LeaseRequired,
                "Acquire the lease of this document first.",
            )
            .with(details)),
            Some(lease) if lease.owner != session => Err(Failure::new(
                Code::LeaseHeld,
                "Another session is editing this document.",
            )
            .with(json!({ "document": grant.document, "owner": lease.owner }))),
            Some(lease) if lease.token != grant.token => Err(Failure::new(
                Code::LeaseStale,
                "The lease changed since this request was prepared.",
            )
            .with(details)),
            Some(lease) => Ok(lease),
        }
    }
}

fn unique<'a>(ids: impl Iterator<Item = &'a String>) -> Outcome<Vec<String>> {
    let mut list: Vec<String> = ids.cloned().collect();
    let given = list.len();
    list.sort();
    list.dedup();
    if list.is_empty() || list.len() != given {
        return Err(Failure::new(
            Code::InvalidRequest,
            "Name at least one document, and each only once.",
        ));
    }
    Ok(list)
}

pub(crate) fn grants(leases: &[LeaseGrant]) -> Outcome<Vec<String>> {
    unique(leases.iter().map(|l| &l.document))
}

impl Core {
    pub(crate) fn lease_view(&self, lease: &Lease) -> Value {
        json!({
            "document": lease.document,
            "token": lease.token,
            "owner": lease.owner,
            "delegatedFrom": lease.origin,
            "expiresInMs": lease.expires_at.saturating_sub(self.clock.now()),
        })
    }

    fn lease_views(&self, documents: &[String]) -> Value {
        let views: Vec<_> = documents
            .iter()
            .filter_map(|d| self.leases.get(d))
            .map(|l| self.lease_view(l))
            .collect();
        json!({ "leases": views })
    }

    fn announce_lease(&mut self, document: &str, reason: &str) {
        let lease = self.leases.get(document).map(|l| self.lease_view(l));
        self.emit(
            "lease.changed",
            json!({ "document": document, "lease": lease, "reason": reason }),
        );
    }

    pub(crate) fn ttl(&self, wanted: Option<u64>) -> Outcome<u64> {
        let ttl = wanted.unwrap_or(self.settings.lease_ttl);
        if !TTL_RANGE.contains(&ttl) {
            return Err(Failure::new(
                Code::InvalidRequest,
                "ttlMs must be between 1000 and 300000.",
            ));
        }
        Ok(ttl)
    }

    /// Takes every document or none. Acquiring a lease one already holds renews it and tells
    /// the current token, which is how a reconnected client finds its place again.
    pub(crate) fn acquire(&mut self, actor: &Actor, params: LeaseAcquire) -> Outcome<Value> {
        let documents = unique(params.documents.iter())?;
        let ttl = self.ttl(params.ttl_ms)?;
        if actor.kind == SessionKind::Tool {
            return Err(Failure::new(Code::Forbidden, "A tool session cannot edit."));
        }
        for document in &documents {
            self.sync(document)?;
            if actor.kind == SessionKind::Ai && !self.tasks.targeted(&actor.id, document) {
                return Err(Failure::new(
                    Code::OutOfScope,
                    "An AI session can only acquire documents its task includes.",
                )
                .with(json!({ "document": document })));
            }
        }
        let conflicts: Vec<_> = documents
            .iter()
            .filter_map(|d| self.leases.get(d))
            .filter(|l| l.owner != actor.id)
            .map(|l| self.lease_view(l))
            .collect();
        if !conflicts.is_empty() {
            return Err(Failure::new(
                Code::LeaseHeld,
                "Another session is editing one of the documents.",
            )
            .with(json!({ "conflicts": conflicts })));
        }
        let now = self.clock.now();
        for document in &documents {
            if let Some(lease) = self.leases.held.get_mut(document) {
                lease.ttl = ttl;
                lease.expires_at = now.saturating_add(ttl);
            } else {
                self.leases.put(document, &actor.id, None, ttl, now);
                self.announce_lease(document, "acquired");
            }
        }
        Ok(self.lease_views(&documents))
    }

    pub(crate) fn renew(&mut self, actor: &Actor, params: LeaseRenew) -> Outcome<Value> {
        let documents = grants(&params.leases)?;
        let ttl = params.ttl_ms.map(|t| self.ttl(Some(t))).transpose()?;
        for grant in &params.leases {
            self.leases.check(&actor.id, grant)?;
        }
        let now = self.clock.now();
        for document in &documents {
            if let Some(lease) = self.leases.held.get_mut(document) {
                lease.ttl = ttl.unwrap_or(lease.ttl);
                lease.expires_at = now.saturating_add(lease.ttl);
            }
        }
        Ok(self.lease_views(&documents))
    }

    pub(crate) fn release(&mut self, actor: &Actor, params: LeaseRelease) -> Outcome<Value> {
        grants(&params.leases)?;
        for grant in &params.leases {
            self.leases.check(&actor.id, grant)?;
        }
        self.give_back(params.leases, "released");
        Ok(json!({}))
    }

    pub(crate) fn delegate(&mut self, actor: &Actor, params: LeaseDelegate) -> Outcome<Value> {
        let documents = grants(&params.leases)?;
        for document in &documents {
            self.sync(document)?;
        }
        self.hand_over(
            actor,
            &params.to,
            &params.leases,
            params.ttl_ms,
            params.settle,
        )?;
        Ok(self.lease_views(&documents))
    }

    pub(crate) fn check_delegation(
        &self,
        actor: &Actor,
        to: &str,
        leases: &[LeaseGrant],
    ) -> Outcome<()> {
        let invalid = |message| Err(Failure::new(Code::DelegationInvalid, message));
        if actor.kind != SessionKind::Human {
            return invalid("Only a human session can delegate its leases.");
        }
        if self
            .sessions
            .get(to)
            .is_none_or(|s| s.kind != SessionKind::Ai)
        {
            return invalid("Leases can only be delegated to an open AI session.");
        }
        for grant in leases {
            self.leases.check(&actor.id, grant)?;
        }
        Ok(())
    }

    /// Gives a document of a kept draft to its sessions, whether they are open or not.
    pub(crate) fn reserve(&mut self, document: &str, actor: &str, approver: &str) -> u64 {
        let (now, ttl) = (self.clock.now(), self.settings.lease_ttl);
        let origin = Some(approver.to_owned());
        self.leases.put(document, actor, origin, ttl, now);
        self.announce_lease(document, "delegated");
        self.leases.issued
    }

    /// Hands leases over without a moment in which they are free.
    pub(crate) fn transfer(&mut self, from: &Actor, to: &str, documents: &[String], ttl: u64) {
        let now = self.clock.now();
        for document in documents {
            self.leases
                .put(document, to, Some(from.id.clone()), ttl, now);
            self.announce_lease(document, "delegated");
        }
    }

    /// The delegating session takes its leases back, whatever the other session is doing.
    pub(crate) fn reclaim(&mut self, actor: &Actor, params: LeaseReclaim) -> Outcome<Value> {
        let documents = unique(params.documents.iter())?;
        for document in &documents {
            let origin = self.leases.get(document).and_then(|l| l.origin.as_ref());
            if origin != Some(&actor.id) {
                return Err(Failure::new(
                    Code::DelegationInvalid,
                    "This session has not delegated the document.",
                )
                .with(json!({ "document": document })));
            }
        }
        let held = self.held(|l| documents.contains(&l.document));
        self.give_back(held, "reclaimed");
        Ok(self.lease_views(&documents))
    }

    fn held(&self, wanted: impl Fn(&Lease) -> bool) -> Vec<LeaseGrant> {
        self.leases
            .iter()
            .filter(|l| wanted(l))
            .map(|l| LeaseGrant {
                document: l.document.clone(),
                token: l.token,
            })
            .collect()
    }

    /// Ends holdings together with the tasks that depend on them.
    fn give_back(&mut self, leases: Vec<LeaseGrant>, reason: &str) {
        for lease in leases {
            // Ending a task may already return this lease and others in the list.
            if self
                .leases
                .get(&lease.document)
                .is_some_and(|l| l.token == lease.token)
            {
                self.cancel_tasks_on(&lease.document, reason, &[]);
                self.hand_back(&lease.document, lease.token, reason);
            }
        }
    }

    /// Ends the holding with this token, if it is still the current one. A delegated lease
    /// returns to its original session if that is still open; otherwise the document is free.
    pub(crate) fn hand_back(&mut self, document: &str, token: u64, reason: &str) {
        if self.leases.get(document).is_none_or(|l| l.token != token) {
            return;
        }
        let Some(lease) = self.leases.held.remove(document) else {
            return;
        };
        if let Some(origin) = lease.origin
            && self.sessions.get(&origin).is_some()
        {
            let now = self.clock.now();
            let ttl = self.settings.lease_ttl;
            self.leases.put(document, &origin, None, ttl, now);
        }
        self.announce_lease(document, reason);
    }

    /// Discards drafts that do not fit any more and fences requests made before the document changed outside the server.
    /// The holder keeps the document but has to read it again to learn the new token.
    pub(crate) fn fence(&mut self, document: &str) {
        let rebased = self.rebase_drafts(document);
        self.cancel_tasks_on(document, "external_change", &rebased);
        let token = self.leases.token();
        if let Some(lease) = self.leases.held.get_mut(document) {
            lease.token = token;
            self.announce_lease(document, "external_change");
        }
        self.tasks.renew_token(document, token);
        for task in &rebased {
            self.announce_rebased(task, document);
        }
    }

    pub(crate) fn drop_lease(&mut self, document: &str, reason: &str) {
        self.cancel_tasks_on(document, reason, &[]);
        if self.leases.held.remove(document).is_some() {
            self.announce_lease(document, reason);
        }
    }

    pub(crate) fn expire_leases(&mut self) {
        let now = self.clock.now();
        let due = self.held(|l| l.expires_at <= now && !self.tasks.waiting(&l.document, l.token));
        self.give_back(due, "expired");
    }

    pub(crate) fn release_session(&mut self, session: &str) {
        self.abandon_submitted(session);
        self.release_all(session, "session_closed");
    }

    /// Frees what a session holds and discards its drafts, except where they wait for an approver.
    pub(crate) fn release_all(&mut self, session: &str, reason: &str) {
        let held = self.held(|l| l.owner == session && !self.tasks.waiting(&l.document, l.token));
        self.give_back(held, reason);
    }
}
