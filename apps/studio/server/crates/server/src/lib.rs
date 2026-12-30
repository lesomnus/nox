//! The local edit server for Nox Studio. The protocol is specified in `PROTOCOL.md`.

mod captures;
mod checks;
pub mod clock;
mod conditions;
pub mod contact;
pub mod disk;
mod documents;
pub mod engine_api;
pub mod error;
mod history;
pub mod http;
mod journal;
mod kept;
mod leases;
mod merge;
mod prepare;
mod preview;
pub mod protocol;
mod selection;
mod sessions;
pub mod studio;
mod tasks;
pub mod tsx;
mod watch;
pub mod workspace;
