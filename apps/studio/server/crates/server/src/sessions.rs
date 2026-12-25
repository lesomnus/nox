//! Client sessions and the stored responses that make requests idempotent.

use std::collections::{BTreeMap, HashMap, VecDeque};

use serde_json::{Value, json};

use crate::protocol::{Reply, SessionKind};

pub struct Session {
    pub id: String,
    pub key: String,
    pub kind: SessionKind,
    pub label: String,
    pub last_seen: u64,
    pub connections: u32,
}

impl Session {
    pub fn view(&self) -> Value {
        json!({
            "id": self.id,
            "kind": self.kind,
            "label": self.label,
            "connected": self.connections > 0,
        })
    }
}

#[derive(Default)]
pub struct Sessions {
    by_id: BTreeMap<String, Session>,
    next: u64,
}

impl Sessions {
    pub fn open(&mut self, key: String, kind: SessionKind, label: String, now: u64) -> &Session {
        self.next += 1;
        let id = format!("s-{}", self.next);
        self.by_id.entry(id.clone()).or_insert(Session {
            id,
            key,
            kind,
            label,
            last_seen: now,
            connections: 0,
        })
    }

    pub fn by_key(&mut self, key: &str) -> Option<&mut Session> {
        self.by_id.values_mut().find(|s| s.key == key)
    }

    pub fn get(&self, id: &str) -> Option<&Session> {
        self.by_id.get(id)
    }

    pub fn get_mut(&mut self, id: &str) -> Option<&mut Session> {
        self.by_id.get_mut(id)
    }

    pub fn remove(&mut self, id: &str) -> Option<Session> {
        self.by_id.remove(id)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Session> {
        self.by_id.values()
    }

    /// Sessions with no open event stream that have been silent for longer than `ttl`.
    pub fn lapsed(&self, now: u64, ttl: u64) -> Vec<String> {
        self.by_id
            .values()
            .filter(|s| s.connections == 0 && now.saturating_sub(s.last_seen) >= ttl)
            .map(|s| s.id.clone())
            .collect()
    }
}

/// Per caller, how many answered requests can still be replayed.
pub const REPLAY_LIMIT: usize = 256;
/// How many callers, including closed sessions, keep their stored responses.
const CALLER_LIMIT: usize = 256;

struct Stored {
    /// Canonical JSON of the request.
    request: String,
    reply: Reply,
}

#[derive(Default)]
struct Caller {
    replies: HashMap<String, Stored>,
    order: VecDeque<String>,
}

/// Stored responses by caller (a session key, or the run token before a session exists).
/// They outlive the session so that a retried close still gets its answer.
#[derive(Default)]
pub struct Replays {
    callers: HashMap<String, Caller>,
    order: VecDeque<String>,
}

pub enum Replay {
    New,
    Same(Box<Reply>),
    Reused,
}

impl Replays {
    pub fn find(&self, caller: &str, id: &str, request: &str) -> Replay {
        match self.callers.get(caller).and_then(|c| c.replies.get(id)) {
            None => Replay::New,
            Some(stored) if stored.request == request => {
                Replay::Same(Box::new(stored.reply.clone()))
            }
            Some(_) => Replay::Reused,
        }
    }

    pub fn store(&mut self, caller: &str, id: String, request: String, reply: Reply) {
        self.order.retain(|c| c != caller);
        self.order.push_back(caller.to_owned());
        if self.order.len() > CALLER_LIMIT
            && let Some(idle) = self.order.pop_front()
        {
            self.callers.remove(&idle);
        }
        let entry = self.callers.entry(caller.to_owned()).or_default();
        entry.order.push_back(id.clone());
        entry.replies.insert(id, Stored { request, reply });
        if entry.order.len() > REPLAY_LIMIT
            && let Some(oldest) = entry.order.pop_front()
        {
            entry.replies.remove(&oldest);
        }
    }
}
