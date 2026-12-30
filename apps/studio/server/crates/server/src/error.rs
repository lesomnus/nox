//! Stable error codes. Every code is listed in PROTOCOL.md.

use axum::http::StatusCode;
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    Unauthorized,
    ForbiddenHost,
    ForbiddenOrigin,
    InvalidRequest,
    PayloadTooLarge,
    RequestIdReused,
    SessionInvalid,
    Forbidden,
    PathOutsideWorkspace,
    UnsupportedFile,
    HardLinked,
    AlreadyExists,
    ReadOnly,
    DocumentNotFound,
    DocumentMissing,
    RevisionConflict,
    LeaseRequired,
    LeaseHeld,
    LeaseStale,
    DelegationInvalid,
    DocumentBusy,
    TaskNotFound,
    TaskClosed,
    NotPreviewed,
    OutOfScope,
    OperationDenied,
    ImportDenied,
    ExecutionPending,
    ExecutionDenied,
    ExecutionNotPending,
    AcknowledgementRequired,
    ReviewRequired,
    ExpansionPending,
    ExpansionNotFound,
    HistoryEmpty,
    HistoryNotFound,
    HistoryBlocked,
    HistoryConflict,
    RecoveryPending,
    EditRejected,
    EngineFailed,
    IoError,
    Internal,
}

impl Code {
    pub fn status(self) -> StatusCode {
        match self {
            Code::Unauthorized | Code::SessionInvalid => StatusCode::UNAUTHORIZED,
            Code::ForbiddenHost
            | Code::ForbiddenOrigin
            | Code::Forbidden
            | Code::OutOfScope
            | Code::OperationDenied
            | Code::ImportDenied
            | Code::ExecutionDenied
            | Code::PathOutsideWorkspace => StatusCode::FORBIDDEN,
            Code::InvalidRequest | Code::UnsupportedFile | Code::HardLinked => {
                StatusCode::BAD_REQUEST
            }
            Code::PayloadTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            Code::DocumentNotFound
            | Code::DocumentMissing
            | Code::TaskNotFound
            | Code::ExpansionNotFound
            | Code::HistoryNotFound => StatusCode::NOT_FOUND,
            Code::RequestIdReused
            | Code::AlreadyExists
            | Code::ReadOnly
            | Code::RevisionConflict
            | Code::LeaseRequired
            | Code::LeaseHeld
            | Code::LeaseStale
            | Code::DelegationInvalid
            | Code::DocumentBusy
            | Code::TaskClosed
            | Code::NotPreviewed
            | Code::ExecutionPending
            | Code::AcknowledgementRequired
            | Code::ExecutionNotPending
            | Code::ReviewRequired
            | Code::ExpansionPending
            | Code::HistoryEmpty
            | Code::HistoryBlocked
            | Code::HistoryConflict => StatusCode::CONFLICT,
            Code::EditRejected => StatusCode::UNPROCESSABLE_ENTITY,
            Code::RecoveryPending => StatusCode::SERVICE_UNAVAILABLE,
            Code::EngineFailed | Code::IoError | Code::Internal => {
                StatusCode::INTERNAL_SERVER_ERROR
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[error("{message}")]
pub struct Failure {
    pub code: Code,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
}

impl Failure {
    pub fn new(code: Code, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn io(action: &str, error: &std::io::Error) -> Self {
        if error.kind() == std::io::ErrorKind::PermissionDenied {
            let message = format!("Studio has no permission to {action}.");
            return Self::new(Code::IoError, message);
        }
        Self::new(Code::IoError, format!("Could not {action}: {error}"))
    }
}

pub type Outcome<T> = Result<T, Failure>;
