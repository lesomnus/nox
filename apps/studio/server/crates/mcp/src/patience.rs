//! Waits for the answer of the person as long as the turn of the chat is open.
//!
//! An agent that somebody runs elsewhere has a client that gives up on a call after a while, so it
//! gets an answer in time and asks again. The chat of Studio waits, and nobody asks twice.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::time::sleep;

use crate::studio::{Failure, Outcome, Studio, list};
use crate::tools::{self, Part};

pub const SCOPE: &str = "studio_request_scope";
/// It asks by itself for what a new component or a new property needs.
pub const EDIT: &str = "studio_edit";
pub const NOT_ANSWERED: &str = "scope_not_answered";
const POLL: Duration = Duration::from_millis(300);

/// Asks for a wider scope and returns once somebody answered, or with why it could not ask.
pub async fn ask(studio: &Arc<Studio>, arguments: &Value) -> Option<Outcome<Vec<Part>>> {
    let mut asked = arguments.clone();
    if let Some(asked) = asked.as_object_mut() {
        asked.insert("wait_seconds".into(), json!(0));
    }
    let outcome = tools::call(studio, SCOPE, &asked).await?;
    let open = outcome
        .as_ref()
        .is_ok_and(|parts| view_of(parts)["answer"] == "none yet");
    if !open {
        return Some(outcome);
    }
    Some(answer(studio, &arguments["task"]).await)
}

/// Edits, for as long as the person thinks about a question that the edit has led to.
pub async fn edit(studio: &Arc<Studio>, arguments: &Value) -> Option<Outcome<Vec<Part>>> {
    loop {
        studio.touch();
        match tools::call(studio, EDIT, arguments).await? {
            Err(failure) if failure.code == NOT_ANSWERED => {}
            outcome => return Some(outcome),
        }
    }
}

fn view_of(parts: &[Part]) -> Value {
    let text = parts.iter().find_map(|part| match part {
        Part::Text(text) => serde_json::from_str(text).ok(),
        Part::Picture(_) => None,
    });
    text.unwrap_or_default()
}

async fn answer(studio: &Arc<Studio>, wanted: &Value) -> Outcome<Vec<Part>> {
    // What was asked for, with the task that it is for.
    let mut asked = Value::Null;
    let (id, approved, documents) = loop {
        // The leases stay with an agent that waits.
        studio.touch();
        let (_, mine) = studio.state().await?;
        let task = mine
            .iter()
            .find(|t| {
                if wanted.is_null() {
                    asked.is_null() || t["id"] == asked["task"]
                } else {
                    t["id"] == *wanted
                }
            })
            .ok_or_else(|| Failure::new("task_closed", "The person ended this task."))?;
        let open = &task["expansion"];
        if asked.is_null() {
            // An answer that was faster than this is the last one.
            let last = task["decisions"].as_object().map_or(0, |d| d.len());
            let last = format!("{}-e{last}", task["id"].as_str().unwrap_or_default());
            asked = json!({
                "task": task["id"],
                "id": if open.is_null() { json!(last) } else { open["id"].clone() },
                "targets": open["targets"],
            });
        }
        let name = asked["id"].as_str().unwrap_or_default();
        if let Some(approved) = task["decisions"][name].as_bool() {
            // Files that somebody else was editing at the time of the answer.
            let missing: Vec<_> = list(&asked["targets"])
                .iter()
                .map(|t| t["document"].clone())
                .filter(|d| !list(&task["attached"]).contains(d))
                .collect();
            break (task["id"].clone(), approved, missing);
        }
        sleep(POLL).await;
    };
    let mut view = json!({ "answer": if approved { "approved" } else { "denied" } });
    if !approved {
        view["message"] = json!("The person said no. The scope is as before.");
    } else if !documents.is_empty()
        && let Err(failure) = attach(studio, &id, &documents).await
    {
        view["message"] = json!(format!(
            "The person said yes, but somebody else is still editing a new file: {}",
            failure.message
        ));
    }
    if let Some(Ok(task)) = tools::call(studio, "studio_task", &json!({ "task": id })).await {
        view["may_change"] = view_of(&task)["may_change"].take();
    }
    Ok(vec![Part::Text(view.to_string())])
}

async fn attach(studio: &Studio, task: &Value, documents: &[Value]) -> Outcome<()> {
    let acquired = studio
        .call("lease.acquire", json!({ "documents": documents }))
        .await?;
    let leases: Vec<_> = list(&acquired["leases"])
        .iter()
        .map(|l| json!({ "document": l["document"], "token": l["token"] }))
        .collect();
    studio
        .call("task.attach", json!({ "task": task, "leases": leases }))
        .await?;
    Ok(())
}
