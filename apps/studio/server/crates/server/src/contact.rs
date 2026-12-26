//! `agent.json` in the state directory: where the running server is, for MCP adapters.
//!
//! It also names the catalog of the workspace, if the server was started with one.
//!
//! The file holds the agent token, which opens AI sessions only. An agent that was not given a
//! task can read documents with it and change nothing.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde_json::json;

pub const FILE: &str = "agent.json";

/// Removes the file when the server stops.
pub struct Contact {
    path: PathBuf,
    text: String,
}

impl Contact {
    pub fn publish(
        state_dir: &Path,
        url: &str,
        agent_token: &str,
        catalog: Option<&Path>,
    ) -> io::Result<Self> {
        let path = state_dir.join(FILE);
        let text = json!({ "url": url, "agentToken": agent_token, "catalog": catalog }).to_string();
        // A reader never sees half a file, and nobody else can read it even for a moment.
        let staged = state_dir.join(format!("{FILE}.{}.tmp", std::process::id()));
        let _ = fs::remove_file(&staged);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(&staged)?.write_all(text.as_bytes())?;
        fs::rename(&staged, &path)?;
        Ok(Self { path, text })
    }
}

impl Drop for Contact {
    fn drop(&mut self) {
        // The next server may have started already.
        if fs::read_to_string(&self.path).is_ok_and(|now| now == self.text) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_file_lives_as_long_as_its_server() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let first = Contact::publish(dir.path(), "http://127.0.0.1:1", "a", None).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let second = Contact::publish(dir.path(), "http://127.0.0.1:2", "b", None).unwrap();
        drop(first);
        assert!(fs::read_to_string(&path).unwrap().contains(":2"));
        drop(second);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
