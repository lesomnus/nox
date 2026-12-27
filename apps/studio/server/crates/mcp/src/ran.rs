//! Waits until the browser of the person has run a draft, so that silence is not taken for success.

use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tokio::time::sleep;

use crate::studio::{Outcome, Studio, list};

/// Vite and the browser need a moment for the last edit.
const MOMENT: Duration = Duration::from_millis(1200);
const PATIENCE: Duration = Duration::from_secs(6);
const POLL: Duration = Duration::from_millis(300);

pub struct Seen {
    /// The document that the person has open.
    open: Value,
    /// Other files that do not run now, such as the open screen if the draft is of a file that it
    /// imports.
    pub others: Vec<Value>,
}

impl Seen {
    /// What a preview says about a file without a problem that no browser is known to have run.
    pub fn doubt(&self, shown: &Value) -> &'static str {
        if shown["ran"] == true {
            ""
        } else if shown["document"] == self.open {
            "The browser has not shown this version, so only its syntax and the files that it imports were checked. Do not say that it works."
        } else {
            "The person has another file open. Unless that one uses this file, no browser has run this version."
        }
    }
}

/// Returns as soon as the screen that the person has open ran or failed, or after a while.
pub async fn settled(studio: &Studio, task: &Value) -> Outcome<Seen> {
    let begun = Instant::now();
    sleep(MOMENT).await;
    loop {
        let state = studio.call("state.read", json!({})).await?;
        let failed: Vec<_> = list(&state["diagnostics"])
            .iter()
            .filter(|r| r["session"] == task["approver"])
            .map(|r| r["document"].clone())
            .collect();
        let open = list(&state["selections"])
            .iter()
            .find(|s| s["session"] == task["approver"])
            .map(|s| s["selection"]["document"].clone())
            .unwrap_or_default();
        let mut waits = false;
        if failed.is_empty() && list(&task["attached"]).contains(&open) {
            let shown = studio
                .call("document.preview", json!({ "document": open }))
                .await?;
            waits = shown["ran"] != true
                && shown["withheld"].is_null()
                && list(&shown["diagnostics"]).is_empty();
        }
        if !waits || begun.elapsed() > PATIENCE {
            let others = failed
                .into_iter()
                .filter(|d| !list(&task["attached"]).contains(d))
                .collect();
            return Ok(Seen { open, others });
        }
        sleep(POLL).await;
    }
}
