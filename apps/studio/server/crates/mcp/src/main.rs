//! `nox-studio-mcp`: gives AI agents the documents, leases and tasks of a running edit server over
//! the Model Context Protocol. It writes no files, holds the agent token only, and cannot answer
//! the questions that belong to a person.

mod content;
mod layout;
mod opened;
mod patience;
mod ran;
mod refusal;
mod rpc;
mod studio;
mod tools;

use std::env;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use studio::{Source, Studio};

const USAGE: &str = "\
Usage: nox-studio-mcp [--root <dir>] [--state-dir <dir>] [--label <name>]

Speaks MCP on standard input and output, for an edit server that is already running.

  --root <dir>        Workspace of the edit server (default: the current directory)
  --state-dir <dir>   Its state directory, if that is not <root>/.nox-studio
  --label <name>      What people see as the name of this agent (default: AI agent)

NOX_STUDIO_URL and NOX_STUDIO_AGENT_TOKEN name the server instead of the state directory.
NOX_STUDIO_CATALOG names a file with the components of the workspace, then.
NOX_STUDIO_SESSION_FILE holds `<id> <key>` of a session that somebody else opens and closes.
It is a file because other users can see the environment and arguments of some processes.";

struct Options {
    source: Source,
    label: String,
    session: Option<(String, String)>,
}

fn options() -> Result<Option<Options>, String> {
    let var = |name: &str| env::var(name).ok().filter(|v| !v.is_empty());
    let mut root = PathBuf::from(".");
    let mut state_dir = var("NOX_STUDIO_STATE_DIR").map(PathBuf::from);
    let mut label = var("NOX_STUDIO_LABEL").unwrap_or_else(|| "AI agent".into());
    let mut args = env::args().skip(1);
    while let Some(name) = args.next() {
        if name == "--help" || name == "-h" {
            return Ok(None);
        }
        let value = args.next().ok_or(format!("{name} needs a value"))?;
        match name.as_str() {
            "--root" => root = value.into(),
            "--state-dir" => state_dir = Some(value.into()),
            "--label" => label = value,
            _ => return Err(format!("unknown option {name}")),
        }
    }
    let source = match (var("NOX_STUDIO_URL"), var("NOX_STUDIO_AGENT_TOKEN")) {
        (Some(url), Some(token)) => Source::Fixed {
            url,
            token,
            catalog: var("NOX_STUDIO_CATALOG").map(PathBuf::from),
        },
        (None, None) => {
            let dir = state_dir.unwrap_or_else(|| root.join(".nox-studio"));
            Source::File(dir.join("agent.json"))
        }
        _ => return Err("set both NOX_STUDIO_URL and NOX_STUDIO_AGENT_TOKEN, or neither".into()),
    };
    let session = match var("NOX_STUDIO_SESSION_FILE") {
        None => None,
        Some(path) => {
            let text = std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?;
            let (id, key) = text
                .split_once(' ')
                .ok_or("NOX_STUDIO_SESSION_FILE must contain `<id> <key>`")?;
            Some((id.to_owned(), key.to_owned()))
        }
    };
    Ok(Some(Options {
        source,
        label,
        session,
    }))
}

#[tokio::main]
async fn main() -> ExitCode {
    // Standard output belongs to the protocol.
    let options = match options() {
        Ok(Some(options)) => options,
        Ok(None) => {
            eprintln!("{USAGE}");
            return ExitCode::SUCCESS;
        }
        Err(message) => {
            eprintln!("nox-studio-mcp: {message}\n\n{USAGE}");
            return ExitCode::FAILURE;
        }
    };
    let studio = Arc::new(Studio::new(options.source, options.label, options.session));
    rpc::serve(studio.clone()).await;
    studio.leave().await;
    ExitCode::SUCCESS
}
