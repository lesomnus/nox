//! Client sessions and the stored responses that make requests idempotent.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use serde_json::{Value, json};

use sha2::{Digest, Sha256};

use crate::protocol::{Reply, SessionKind};

/// What is written down of a key. It proves who has the key without giving it away.
pub fn hashed(key: &str) -> String {
    hex::encode(Sha256::digest(key))
}

pub struct Session {
    pub id: String,
    pub key: String,
    pub kind: SessionKind,
    /// Different from the labels of all other open sessions.
    pub label: String,
    /// Which of the client's colors marks what this session does.
    pub color: usize,
    pub last_seen: u64,
    pub connections: u32,
    /// Whether it ever had an event stream.
    pub streamed: bool,
    /// How long it may do nothing, even with an event stream.
    pub idle_ms: Option<u64>,
}

impl Session {
    pub fn view(&self) -> Value {
        json!({
            "id": self.id,
            "kind": self.kind,
            "label": self.label,
            "color": self.color,
            "connected": self.connections > 0,
        })
    }
}

/// How many colors a client needs to tell sessions apart.
const COLORS: usize = 8;

#[derive(Default)]
pub struct Sessions {
    by_id: BTreeMap<String, Session>,
    next: u64,
}

impl Sessions {
    /// How many IDs were given out.
    pub fn issued(&self) -> u64 {
        self.next
    }

    /// Leaves out the IDs of an earlier run.
    pub fn skip(&mut self, issued: u64) {
        self.next = self.next.max(issued);
    }

    /// `again` is the ID of a session that comes back. Nobody else has it.
    pub fn open(
        &mut self,
        again: Option<String>,
        key: String,
        kind: SessionKind,
        label: String,
        idle_ms: Option<u64>,
        now: u64,
    ) -> &Session {
        let id = again.unwrap_or_else(|| {
            self.next += 1;
            format!("s-{}", self.next)
        });
        let label = self.distinct(kind, label);
        // Nobody looks at the color of a tool.
        let color = match kind {
            SessionKind::Tool => 0,
            _ => self.free_color(),
        };
        self.by_id.entry(id.clone()).or_insert(Session {
            id,
            key,
            kind,
            label,
            color,
            last_seen: now,
            connections: 0,
            streamed: false,
            idle_ms,
        })
    }

    /// Leaves out the IDs up to this one, which belong to sessions of an earlier run.
    pub fn skip_to(&mut self, id: &str) {
        let number = id.strip_prefix("s-").and_then(|n| n.parse().ok());
        self.skip(number.unwrap_or(0));
    }

    /// The label, or one like it that no open session has. Windows count on; the name of an agent
    /// can end with a number of its own.
    fn distinct(&self, kind: SessionKind, label: String) -> String {
        let label = match (label.trim(), kind) {
            ("", SessionKind::Human) => "Window".to_owned(),
            ("", SessionKind::Ai) => "AI agent".to_owned(),
            ("", SessionKind::Tool) => "Tool".to_owned(),
            (label, _) => label.to_owned(),
        };
        let base = match (kind, label.rsplit_once(' ')) {
            (SessionKind::Human, Some((base, end))) if end.parse::<u32>().is_ok() => base,
            _ => &label,
        };
        let numbered = |number: usize| match kind {
            SessionKind::Human => format!("{base} {number}"),
            _ => format!("{label} ({number})"),
        };
        let mut free = true;
        let mut taken = HashSet::new();
        for session in self.by_id.values() {
            free &= session.label != label;
            let rest = session.label.strip_prefix(base).unwrap_or_default();
            let digits = rest.trim_matches([' ', '(', ')']);
            taken.extend(digits.parse::<usize>());
        }
        if free {
            return label;
        }
        let number = (2..).find(|n| !taken.contains(n)).unwrap_or(2);
        numbered(number)
    }

    fn free_color(&self) -> usize {
        let mut used = [false; COLORS];
        for session in self.by_id.values() {
            if session.kind != SessionKind::Tool {
                used[session.color % COLORS] = true;
            }
        }
        let next = self.by_id.len() % COLORS;
        used.iter().position(|used| !used).unwrap_or(next)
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

    /// Sessions that asked to end when they do nothing, and have been silent for that long.
    pub fn idle(&self, now: u64) -> Vec<String> {
        self.by_id
            .values()
            .filter(|s| {
                s.idle_ms
                    .is_some_and(|idle| now.saturating_sub(s.last_seen) >= idle)
            })
            .map(|s| s.id.clone())
            .collect()
    }

    /// Sessions whose event streams have all ended and that have been silent for `grace` since.
    pub fn away(&self, now: u64, grace: u64) -> Vec<String> {
        self.lapsed(now, grace)
            .into_iter()
            .filter(|id| self.by_id.get(id).is_some_and(|s| s.streamed))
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
