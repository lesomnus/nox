//! JSON-RPC over standard input and output, one message per line.
//!
//! Speaks MCP 2026-07-28, where every request names its version, and the versions before it, which
//! start with `initialize`. No request depends on an earlier one in either case.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;
use tokio::task::AbortHandle;

use crate::content;
use crate::patience;
use crate::studio::{Studio, keep_alive};
use crate::tools::{self, Part};

const MODERN: &str = "2026-07-28";
/// Newest first.
const LEGACY: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION_KEY: &str = "io.modelcontextprotocol/protocolVersion";

struct RpcError {
    code: i64,
    message: String,
    data: Value,
}

fn error(code: i64, message: impl Into<String>) -> RpcError {
    RpcError {
        code,
        message: message.into(),
        data: Value::Null,
    }
}

type Running = Arc<Mutex<HashMap<String, AbortHandle>>>;

pub async fn serve(studio: Arc<Studio>) {
    let (out, mut messages) = mpsc::unbounded_channel::<Value>();
    let writer = tokio::spawn(async move {
        let mut stdout = tokio::io::stdout();
        while let Some(message) = messages.recv().await {
            // serde_json escapes line breaks, so a message is always one line.
            let line = format!("{message}\n");
            if stdout.write_all(line.as_bytes()).await.is_err() || stdout.flush().await.is_err() {
                break;
            }
        }
    });
    let running = Running::default();
    let mut alive = None;
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
            let _ = out.send(failed(&Value::Null, error(-32700, "This is not JSON.")));
            continue;
        };
        // Some clients start a process only to ask what it speaks. People should not see that one
        // as an agent they can delegate to.
        let probe = message["method"] == "server/discover";
        if alive.is_none() && !probe && message["method"].is_string() {
            alive = Some(tokio::spawn(keep_alive(studio.clone())));
        }
        receive(&studio, &running, &out, message);
    }
    if let Some(alive) = alive {
        alive.abort();
    }
    // Whatever still runs only waits. Its client is gone.
    if let Ok(running) = running.lock() {
        running.values().for_each(AbortHandle::abort);
    }
    drop(out);
    let _ = tokio::time::timeout(std::time::Duration::from_secs(1), writer).await;
}

fn failed(id: &Value, failure: RpcError) -> Value {
    let mut error = json!({ "code": failure.code, "message": failure.message });
    if !failure.data.is_null() {
        error["data"] = failure.data;
    }
    json!({ "jsonrpc": "2.0", "id": id, "error": error })
}

fn receive(
    studio: &Arc<Studio>,
    running: &Running,
    out: &mpsc::UnboundedSender<Value>,
    message: Value,
) {
    let id = message["id"].clone();
    let Some(method) = message["method"].as_str().map(str::to_owned) else {
        // Answers are for requests, and this server sends none.
        if message.get("result").is_none() && message.get("error").is_none() {
            let _ = out.send(failed(&id, error(-32600, "This is not a request.")));
        }
        return;
    };
    let key = id.to_string();
    if id.is_null() {
        if method == "notifications/cancelled"
            && let Ok(mut running) = running.lock()
            && let Some(task) = running.remove(&message["params"]["requestId"].to_string())
        {
            task.abort();
        }
        return;
    }
    let (studio, out) = (studio.clone(), out.clone());
    let (held, name) = (running.clone(), key.clone());
    // The task cannot end before it is in the list.
    let Ok(mut list) = running.lock() else {
        return;
    };
    let task = tokio::spawn(async move {
        let answer = match answer(&studio, &method, &message["params"]).await {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(failure) => failed(&id, failure),
        };
        let waiting = held.lock().is_ok_and(|mut l| l.remove(&name).is_some());
        // A cancelled request gets no answer.
        if waiting {
            let _ = out.send(answer);
        }
    });
    list.insert(key, task.abort_handle());
}

async fn answer(studio: &Arc<Studio>, method: &str, params: &Value) -> Result<Value, RpcError> {
    let version = &params["_meta"][VERSION_KEY];
    let modern = !version.is_null();
    if modern && version != MODERN {
        return Err(RpcError {
            code: -32022,
            message: "This protocol version is not supported.".into(),
            data: json!({ "supported": [MODERN], "requested": version }),
        });
    }
    let mut result = match method {
        "initialize" => return Ok(initialize(params)),
        "ping" if !modern => return Ok(json!({})),
        "server/discover" => json!({
            "supportedVersions": [MODERN],
            "capabilities": capabilities(),
            "instructions": content::INSTRUCTIONS,
            "_meta": { "io.modelcontextprotocol/serverInfo": info() },
        }),
        "tools/list" => json!({ "tools": tools::list() }),
        "tools/call" => call(studio, params).await?,
        "resources/list" => json!({ "resources": content::resources() }),
        "resources/templates/list" => json!({ "resourceTemplates": [] }),
        "resources/read" => {
            let uri = params["uri"].as_str().unwrap_or_default();
            let Some(found) = content::read(uri) else {
                let code = if modern { -32602 } else { -32002 };
                return Err(RpcError {
                    data: json!({ "uri": uri }),
                    ..error(code, "There is no such resource.")
                });
            };
            json!({ "contents": [found] })
        }
        "prompts/list" => json!({ "prompts": content::prompts() }),
        "prompts/get" => content::prompt(params).ok_or_else(|| {
            error(
                -32602,
                "There is no such prompt, or its request is missing.",
            )
        })?,
        _ => return Err(error(-32601, format!("There is no method {method}."))),
    };
    result["resultType"] = json!("complete");
    if !matches!(method, "tools/call" | "prompts/get") {
        // Everything listed here is part of the program.
        result["ttlMs"] = json!(3_600_000);
        result["cacheScope"] = json!("public");
    }
    Ok(result)
}

async fn call(studio: &Arc<Studio>, params: &Value) -> Result<Value, RpcError> {
    let name = params["name"].as_str().unwrap_or_default();
    let empty = json!({});
    let arguments = params.get("arguments").unwrap_or(&empty);
    studio.touch();
    let outcome = if studio.is_chat() && name == patience::SCOPE {
        patience::ask(studio, arguments).await
    } else if studio.is_chat() && name == patience::EDIT {
        patience::edit(studio, arguments).await
    } else {
        tools::call(studio, name, arguments).await
    };
    let outcome = outcome.ok_or_else(|| error(-32602, format!("There is no tool {name}.")))?;
    studio.touch();
    let (parts, is_error) = match outcome {
        Ok(parts) => (parts, false),
        // The model can correct these itself.
        Err(failure) => (vec![Part::Text(failure.view().to_string())], true),
    };
    let content: Vec<_> = parts
        .into_iter()
        .map(|part| match part {
            Part::Text(text) => json!({ "type": "text", "text": text }),
            Part::Picture(data) => {
                json!({ "type": "image", "data": data, "mimeType": "image/png" })
            }
        })
        .collect();
    Ok(json!({ "content": content, "isError": is_error }))
}

fn info() -> Value {
    json!({
        "name": "nox-studio",
        "title": "Nox Studio",
        "version": env!("CARGO_PKG_VERSION"),
    })
}

fn capabilities() -> Value {
    json!({ "tools": {}, "resources": {}, "prompts": {} })
}

fn initialize(params: &Value) -> Value {
    let wanted = params["protocolVersion"].as_str().unwrap_or_default();
    let version = LEGACY.iter().find(|v| **v == wanted).unwrap_or(&LEGACY[0]);
    json!({
        "protocolVersion": version,
        "capabilities": capabilities(),
        "serverInfo": info(),
        "instructions": content::INSTRUCTIONS,
    })
}
