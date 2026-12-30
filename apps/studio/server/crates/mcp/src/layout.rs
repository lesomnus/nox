//! What an edit does to the layout, as far as a page can tell without a picture. The browser of the
//! person measures it. It costs the agent no look at the screen, and is left out if nobody shows
//! the file.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde_json::{Map, Value, json};
use tokio::time::{sleep, timeout};

use crate::studio::{Studio, list as items};

/// The page has to show the new version first.
const WAIT: Duration = Duration::from_secs(3);
const POLL: Duration = Duration::from_millis(80);
/// Properties that change no size. A font can, and so can what is not known here.
const LOOKS: [&str; 9] = [
    "color",
    "background",
    "shadow",
    "opacity",
    "radius",
    "cursor",
    "data-nox-name",
    "aria-label",
    "href",
];
/// What the browser calls a problem, and what an agent reads. Screenshots have the same.
const PROBLEMS: [(&str, &str); 4] = [
    ("past", "cut_off_right"),
    ("bottom", "cut_off_bottom"),
    ("broken", "broken_words"),
    ("over", "past_their_parent"),
];

/// Whether something can have another size or place after these commands.
pub fn moves(commands: &Value) -> bool {
    items(commands).iter().any(|c| {
        let is_value = matches!(c["type"].as_str(), Some("set" | "unset" | "list"));
        !is_value || !LOOKS.iter().any(|name| c["name"] == *name)
    })
}

/// Gives the lists of layers in an answer of the browser the names that an agent reads.
pub fn rename(about: &mut Map<String, Value>) {
    for (from, to) in PROBLEMS {
        if let Some(layers) = about.shift_remove(from) {
            about.insert(to.into(), layers);
        }
    }
}

/// What the page finds in the version with this revision, if the approver shows the file.
pub async fn measure(
    studio: &Studio,
    (state, task): (&Value, &Value),
    document: &Value,
    revision: &str,
) -> Option<Value> {
    let known = studio.layout.lock().ok()?.clone();
    if let Some((_, found)) = known.filter(|(d, f)| d == document && f["revision"] == revision) {
        return Some(found);
    }
    let is_open =
        |s: &Value| s["session"] == task["approver"] && s["selection"]["document"] == *document;
    if studio.blind.load(Ordering::Relaxed) || !items(&state["selections"]).iter().any(is_open) {
        return None;
    }
    let params = json!({ "task": task["id"], "document": document, "layout": true });
    let answer = timeout(WAIT, async {
        let asked = studio.call("capture.request", params).await.ok()?;
        loop {
            let answer = studio.call("capture.read", asked.clone()).await.ok()?;
            if answer["state"] != "waiting" {
                return Some(answer);
            }
            sleep(POLL).await;
        }
    })
    .await;
    // Whoever is not there does not answer the next time either.
    studio.blind.store(answer.is_err(), Ordering::Relaxed);
    let mut answer = answer.ok()??;
    let found = answer["layout"].take();
    if found["revision"] != revision {
        return None;
    }
    if let Ok(mut known) = studio.layout.lock() {
        *known = Some((document.clone(), found.clone()));
    }
    Some(found)
}

/// The problems that were not there before. `nodes` tells which layer is which.
pub fn problems(before: Option<&Value>, after: &Value, nodes: &[Value]) -> Option<Value> {
    let from: HashMap<_, _> = nodes
        .iter()
        .filter_map(|n| Some((n["to"].as_str()?, &n["from"])))
        .collect();
    let mut view = Map::new();
    for (kind, name) in PROBLEMS {
        let old = before.map(|b| items(&b[kind])).unwrap_or_default();
        let is_new = |id: &&Value| {
            let was = id.as_str().and_then(|id| from.get(id)).copied();
            !was.is_some_and(|was| old.contains(was))
        };
        let new: Vec<_> = items(&after[kind]).iter().filter(is_new).collect();
        if !new.is_empty() {
            view.insert(name.into(), json!(new));
        }
    }
    if view.is_empty() {
        return None;
    }
    view.insert("frame".into(), after["frame"].clone());
    Some(Value::Object(view))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_only_what_an_edit_has_caused() {
        let before = json!({ "past": ["n3"], "broken": ["n1"] });
        let after =
            json!({ "past": ["n4"], "broken": ["n1", "n2"], "bottom": ["n2"], "frame": 480 });
        let nodes = [
            json!({ "from": "n1", "to": "n1" }),
            json!({ "from": "n2", "to": "n2" }),
            json!({ "from": "n3", "to": "n4" }),
        ];
        assert_eq!(
            problems(Some(&before), &after, &nodes),
            Some(json!({ "cut_off_bottom": ["n2"], "broken_words": ["n2"], "frame": 480 }))
        );
        assert_eq!(
            problems(Some(&after), &after, &nodes[..2]),
            Some(json!({
                "cut_off_right": ["n4"], "frame": 480,
            }))
        );
        assert_eq!(problems(None, &json!({}), &nodes), None);
    }

    #[test]
    fn a_color_moves_nothing() {
        let set = |name: &str| json!([{ "type": "set", "id": "n0", "name": name }]);
        assert!(!moves(&set("color")));
        assert!(moves(&set("padding")));
        assert!(moves(&json!([{ "type": "remove", "id": "n0" }])));
    }
}
