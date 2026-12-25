use std::io::Read;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use nox_studio_server::clock::SystemClock;
use nox_studio_server::contact::Contact;
use nox_studio_server::disk::RealDisk;
use nox_studio_server::http::{Access, serve};
use nox_studio_server::studio::{ExecutionPolicy, Settings, Studio, secret};
use nox_studio_server::tsx::TsxEngine;
use tokio::net::TcpListener;

const USAGE: &str = "\
nox-studio-server --root <dir> [options]

  --root <dir>           Workspace whose TSX files may be edited
  --port <port>          Loopback port (default 6011, 0 picks a free one)
  --own <dir>            Directory with sources of Studio itself, which cannot be opened;
                         relative to the root, repeatable
  --state-dir <dir>      Where to keep the write journal (default <root>/.nox-studio)
  --catalog <file>       JSON with the components that can be edited (default: those of the Nox
                         that this server was built with)
  --print-width <n>      The columns of a line in the settings of the formatter (default 80)
  --execution-policy <p> When code of an AI session may run before it is committed:
                         ask (default), trusted-session or never
  --allow-origin <url>   Extra browser origin; repeatable
  --allow-host <host>    Extra Host header value, with port; repeatable
  --exit-with-stdin      Stop when standard input closes (for a parent process)

NOX_STUDIO_TOKEN and NOX_STUDIO_AGENT_TOKEN set the run tokens; both default to random ones.";

struct Options {
    root: String,
    port: u16,
    own: Vec<PathBuf>,
    state_dir: Option<String>,
    catalog: Option<PathBuf>,
    width: Option<usize>,
    origins: Vec<String>,
    hosts: Vec<String>,
    exit_with_stdin: bool,
    execution: ExecutionPolicy,
}

fn options(mut args: impl Iterator<Item = String>) -> Result<Options, String> {
    let mut root = None;
    let mut options = Options {
        root: String::new(),
        port: 6011,
        own: Vec::new(),
        state_dir: None,
        catalog: None,
        width: None,
        origins: vec![
            "http://127.0.0.1:6010".into(),
            "http://localhost:6010".into(),
        ],
        hosts: Vec::new(),
        exit_with_stdin: false,
        execution: ExecutionPolicy::Ask,
    };
    while let Some(name) = args.next() {
        if name == "--exit-with-stdin" {
            options.exit_with_stdin = true;
            continue;
        }
        let value = args.next().ok_or(format!("{name} needs a value"))?;
        match name.as_str() {
            "--root" => root = Some(value),
            "--port" => options.port = value.parse().map_err(|_| "invalid --port")?,
            "--own" => options.own.push(value.into()),
            "--state-dir" => options.state_dir = Some(value),
            "--catalog" => options.catalog = Some(value.into()),
            "--print-width" => {
                let width = value.parse().ok().filter(|w| (20..=1000).contains(w));
                options.width = Some(width.ok_or("--print-width is a number from 20 to 1000")?);
            }
            "--execution-policy" => {
                options.execution = match value.as_str() {
                    "ask" => ExecutionPolicy::Ask,
                    "trusted-session" => ExecutionPolicy::TrustedSession,
                    "never" => ExecutionPolicy::Never,
                    _ => return Err("--execution-policy is ask, trusted-session or never".into()),
                }
            }
            "--allow-origin" => options.origins.push(value),
            "--allow-host" => options.hosts.push(value),
            _ => return Err(format!("unknown option {name}")),
        }
    }
    options.root = root.ok_or("--root is required")?;
    Ok(options)
}

fn token(name: &str) -> Result<String, String> {
    match std::env::var(name) {
        Ok(value) if value.len() >= 16 && value.bytes().all(|b| b.is_ascii_alphanumeric()) => {
            Ok(value)
        }
        Ok(_) => Err(format!("{name} must have at least 16 letters or digits")),
        Err(_) => secret().map_err(|e| e.to_string()),
    }
}

async fn stopped(exit_with_stdin: bool) {
    let interrupt = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        use tokio::signal::unix::{SignalKind, signal};
        match signal(SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    let (closed, parent) = tokio::sync::oneshot::channel();
    if exit_with_stdin {
        // A plain thread: a blocking read on the runtime would hold up its shutdown.
        std::thread::spawn(move || {
            let _ = std::io::copy(&mut std::io::stdin().lock().by_ref(), &mut std::io::sink());
            let _ = closed.send(());
        });
    }
    tokio::select! {
        () = interrupt => {}
        () = terminate => {}
        _ = parent, if exit_with_stdin => {}
    }
}

async fn run(options: Options) -> Result<(), String> {
    let text = |e: std::io::Error| e.to_string();
    let token_user = token("NOX_STUDIO_TOKEN")?;
    let token_agent = token("NOX_STUDIO_AGENT_TOKEN")?;
    if token_user == token_agent {
        return Err("the two run tokens must differ".into());
    }
    let mut settings = Settings::new(options.root);
    if let Some(directory) = options.state_dir {
        settings.state_dir = directory.into();
    }
    settings.own = options.own;
    settings.execution = options.execution;
    settings.catalog.clone_from(&options.catalog);
    let catalog = match &options.catalog {
        Some(path) => Some(
            std::fs::read_to_string(path)
                .map_err(|e| format!("could not read {}: {e}", path.display()))?,
        ),
        None => None,
    };
    let engine = TsxEngine::new(catalog.as_deref(), options.width)?;
    let state_dir = settings.state_dir.clone();
    let studio = Studio::new(
        settings,
        Arc::new(engine),
        Arc::new(RealDisk),
        Arc::new(SystemClock::default()),
    )
    .map_err(text)?;
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, options.port)))
        .await
        .map_err(|e| format!("could not listen on port {}: {e}", options.port))?;
    let address = listener.local_addr().map_err(text)?;
    let mut hosts = options.hosts;
    hosts.push(format!("127.0.0.1:{}", address.port()));
    hosts.push(format!("localhost:{}", address.port()));
    // Lets MCP adapters find this run. It never holds the token of the user.
    let contact = Contact::publish(
        &state_dir,
        &format!("http://{address}"),
        &token_agent,
        options.catalog.as_deref(),
    )
    .map_err(|e| format!("could not write {}: {e}", state_dir.display()))?;
    println!(
        "{}",
        serde_json::json!({
            "event": "ready",
            "url": format!("http://{address}"),
            "token": token_user,
            "agentToken": token_agent,
        })
    );
    let ticking = studio.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(500));
        loop {
            interval.tick().await;
            let studio = ticking.clone();
            let _ = tokio::task::spawn_blocking(move || studio.tick()).await;
        }
    });
    let access = Access {
        token: token_user,
        agent_token: token_agent,
        origins: options.origins,
        hosts,
    };
    let (stop, stopping) = tokio::sync::watch::channel(false);
    let exit_with_stdin = options.exit_with_stdin;
    tokio::spawn(async move {
        stopped(exit_with_stdin).await;
        let _ = stop.send(true);
    });
    let wait = |mut signal: tokio::sync::watch::Receiver<bool>| async move {
        let _ = signal.wait_for(|stop| *stop).await;
    };
    let server = serve(listener, studio, access, wait(stopping.clone()));
    let result = tokio::select! {
        result = server => result.map_err(text),
        // Open event streams never end by themselves, so do not wait for them for long.
        () = async { wait(stopping).await; tokio::time::sleep(Duration::from_secs(1)).await } => Ok(()),
    };
    drop(contact);
    result
}

fn main() -> ExitCode {
    let options = match options(std::env::args().skip(1)) {
        Ok(options) => options,
        Err(message) => {
            eprintln!("{message}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    let result = tokio::runtime::Runtime::new()
        .map_err(|e| e.to_string())
        .and_then(|runtime| runtime.block_on(run(options)));
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("nox-studio-server: {message}");
            ExitCode::FAILURE
        }
    }
}
