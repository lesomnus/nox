//! What of a file an agent works on. A component of the app is one layer on a screen, as it is for
//! a person in Studio (`src/state/component.ts`): what is inside belongs to its definition, which
//! is changed where that component is open.

use serde_json::{Map, Value, json};

use crate::studio::{Failure, Outcome, list as items};

fn at(value: &Value, name: &str) -> u64 {
    value[name].as_u64().unwrap_or_default()
}
fn names(component: &Value, wanted: &str) -> bool {
    component["name"] == wanted
}
/// Letters and digits, to compare the name of a file with that of a component.
fn plain(name: &str) -> String {
    let kept = name.chars().filter(|c| c.is_alphanumeric());
    kept.flat_map(char::to_lowercase).collect()
}

/// The component that the canvas shows for a file.
fn screen_of(model: &Value) -> Option<&Value> {
    let components = items(&model["components"]);
    let by = |name: &str| {
        let has = |c: &&Value| items(&c["exports"]).iter().any(|e| e == name);
        components.iter().find(has)
    };
    let mut exports: Vec<_> = components
        .iter()
        .flat_map(|c| items(&c["exports"]))
        .filter_map(Value::as_str)
        .filter(|name| name.starts_with(|c: char| c.is_ascii_uppercase()))
        .collect();
    exports.sort_unstable();
    let file = model["file"].as_str().unwrap_or_default();
    let file = file.rsplit('/').next().unwrap_or(file);
    let own = plain(file.strip_suffix(".tsx").unwrap_or(file));
    let own = exports.iter().find(|name| plain(name) == own);
    by("default").or_else(|| by(own.or(exports.first())?))
}

/// The innermost component around a position.
fn around(model: &Value, position: u64) -> Option<&Value> {
    let inside = |c: &&Value| at(c, "start") <= position && position < at(c, "end");
    items(&model["components"]).iter().rfind(inside)
}

/// Every use of a component that the file shows more than once.
const DEFINITION: &str = "definition";

pub struct View<'a> {
    model: &'a Value,
    /// Without one, the file is a screen.
    open: Option<&'a Value>,
}

impl<'a> View<'a> {
    /// Opens the component that the agent names, or else the only one the task is about.
    pub fn new(model: &'a Value, named: Option<&str>, task: Option<&str>) -> Outcome<Self> {
        let components = items(&model["components"]);
        let find = |name: &str| {
            let top = |c: &&Value| names(c, name) && c["top"] == true;
            let found = components.iter().find(top);
            found.or_else(|| components.iter().find(|c| names(c, name)))
        };
        let open = match named {
            Some(name) => Some(find(name).ok_or_else(|| {
                let there: Vec<_> = components.iter().map(|c| &c["name"]).collect();
                let mut failure = Failure::new(
                    "unknown_component",
                    format!("This file declares no component {name}. An imported one is opened in its own file."),
                );
                failure.details = json!({ "components": there });
                failure
            })?),
            None => task.and_then(find),
        };
        let screen = screen_of(model);
        let is_screen = |c: &&Value| screen.is_some_and(|s| at(s, "start") == at(c, "start"));
        Ok(Self {
            model,
            open: open.filter(|c| !is_screen(c)),
        })
    }

    fn is_used(&self, component: &Value) -> bool {
        self.uses(component) > 0
    }
    fn uses(&self, component: &Value) -> usize {
        let start = at(component, "start");
        let uses = |l: &&Value| l["local"] == true && at(&l["definition"], "start") == start;
        items(&self.model["layers"]).iter().filter(uses).count()
    }

    /// The component that has to be open to change a layer, if it is not.
    fn closed(&self, layer: &Value) -> Option<&'a Value> {
        let home = around(self.model, at(layer, "start"));
        let start = |c: Option<&Value>| c.map(|c| at(c, "start"));
        if let Some(open) = self.open {
            let screen = screen_of(self.model);
            return (start(home) != start(Some(open))).then(|| home.or(screen))?;
        }
        home.filter(|c| start(home) != start(screen_of(self.model)) && self.is_used(c))
    }

    /// The layers that can be changed now.
    pub fn layers(&self) -> impl Iterator<Item = &'a Value> {
        let layers = items(&self.model["layers"]).iter();
        layers.filter(|layer| self.closed(layer).is_none())
    }

    /// The scope that a command about a layer has to name, as code shows the layer more than once.
    /// Whoever opened a component has said already that all of its copies change.
    pub fn scope_of(&self, layer: &'a Value) -> Option<&'a str> {
        let unlock = |f: &'a Value| f["unlock"].as_str();
        let named = layer["scope"].as_str();
        let named = named.or_else(|| layer["scoped"]["scope"].as_str());
        let named = named.or_else(|| items(&layer["fields"]).iter().find_map(unlock));
        named.filter(|scope| *scope != DEFINITION || self.open.is_none())
    }

    /// Adds the scope that opening the component has chosen.
    pub fn complete(&self, command: &mut Map<String, Value>) {
        if self.open.is_none() || command.contains_key("scope") {
            return;
        }
        let shared = |layer: &&Value| {
            let scopes = [&layer["scope"], &layer["scoped"]["scope"]];
            let fields = items(&layer["fields"]).iter().map(|f| &f["unlock"]);
            scopes.into_iter().chain(fields).any(|s| *s == DEFINITION)
        };
        let id = command.get("id");
        let layer = self.layers().find(|l| id == Some(&l["id"]));
        if layer.as_ref().is_some_and(shared) {
            command.insert("scope".into(), json!(DEFINITION));
        }
    }

    /// The components of the file, if there is more than the one that is shown.
    pub fn describe(&self, view: &mut Map<String, Value>) {
        if let Some(open) = self.open {
            view.insert("open_component".into(), open["name"].clone());
        }
        let others: Vec<_> = items(&self.model["components"])
            .iter()
            .filter(|c| self.is_used(c))
            .map(|c| json!({ "name": c["name"], "line": c["line"], "used": self.uses(c) }))
            .collect();
        if !others.is_empty() {
            view.insert("components".into(), json!(others));
        }
        if self.model["empty"] == true {
            view.insert("empty".into(), json!(true));
        }
        let problems = items(&self.model["problems"]);
        if !problems.is_empty() {
            view.insert("problems".into(), json!(problems));
        }
    }

    /// Refuses a command about the inside of a component that is not open.
    pub fn permit(&self, command: &Map<String, Value>, ranges: &Value) -> Result<(), Failure> {
        let layers = items(&self.model["layers"]);
        let named = ["id", "parent", "to"]
            .iter()
            .filter_map(|n| command.get(*n)?.as_str())
            .filter_map(|id| layers.iter().find(|l| l["id"] == id));
        let of_range = command.get("range").and_then(|range| {
            let range = items(ranges).iter().find(|r| r["id"] == *range)?;
            let symbol = range["symbol"].as_str()?.split('.').next()?;
            let components = items(&self.model["components"]);
            let owner = components
                .iter()
                .find(|c| names(c, symbol) && c["top"] == true)?;
            Some(json!({ "start": owner["start"] }))
        });
        for layer in named.chain(of_range.as_ref()) {
            let Some(component) = self.closed(layer) else {
                continue;
            };
            let name = component["name"].as_str().unwrap_or_default();
            let id = layer["id"].as_str().map_or("This range", |id| id);
            let mut failure = Failure::new(
                "inside_component",
                format!(
                    "{id} is inside the component {name}, which is one element here. A change there shows wherever {name} is used. If that is what was asked, open it: repeat the call with \"component\": \"{name}\"."
                ),
            );
            failure.details = json!({ "component": name });
            return Err(failure);
        }
        Ok(())
    }
}

/// The only component that the task may change in a document.
pub fn of_task<'a>(task: &'a Value, document: &Value) -> Option<&'a str> {
    let mut targets = items(&task["targets"])
        .iter()
        .filter(|t| t["document"] == *document);
    let target = targets.next()?;
    let mut named = items(&target["components"])
        .iter()
        .chain(items(&target["jsx"]));
    match (named.next(), named.next(), targets.next()) {
        (Some(only), None, None) => only.as_str(),
        _ => None,
    }
}
