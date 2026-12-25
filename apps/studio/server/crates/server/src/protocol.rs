//! Wire types. See PROTOCOL.md.

use serde::{Deserialize, Serialize};
use serde_json::Value;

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
    #[serde(rename = "document.open")]
    DocumentOpen(DocumentOpen),
    #[serde(rename = "document.read")]
    DocumentRead(DocumentRead),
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
}

impl Request {
    /// Reads are answered afresh; everything else is stored under its request ID.
    pub fn is_read(&self) -> bool {
        matches!(self, Request::StateRead(_) | Request::DocumentRead(_))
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
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionOpen {
    pub kind: SessionKind,
    pub label: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentOpen {
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentRead {
    pub document: String,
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
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeaseReclaim {
    pub documents: Vec<String>,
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
