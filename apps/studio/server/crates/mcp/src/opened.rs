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
pub fn around(model: &Value, position: u64) -> Option<&Value> {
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

    /// The name of the component that has to be open to change a layer, if it is not.
    pub fn inside(&self, layer: &Value) -> Option<&'a str> {
        self.closed(layer)?["name"].as_str()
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

    /// Every layer of the file, also inside of components that are closed.
    pub fn all(&self) -> &'a [Value] {
        items(&self.model["layers"])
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

/// The code of a component of a file, from the start of its first line.
pub fn code_of<'s>(component: &Value, source: &'s str) -> &'s str {
    // The model counts in UTF-16 units.
    let byte = |wanted: u64| {
        let mut units = 0;
        let place = source.char_indices().find(|(_, c)| {
            let is_there = units >= wanted;
            units += c.len_utf16() as u64;
            is_there
        });
        place.map_or(source.len(), |(at, _)| at)
    };
    let (start, end) = (byte(at(component, "start")), byte(at(component, "end")));
    // It begins with the name, behind `function` or `const`.
    let line = source[..start].rfind('\n').map_or(0, |at| at + 1);
    &source[line..end]
}

/// Whether the parameters of a component name a type of the file, which a new property changes.
pub fn has_type_apart(component: &Value, source: &str) -> bool {
    let code = code_of(component, source);
    // The body begins behind the parameters.
    let ends = [") {", ") =>", ")=>", "){"]
        .iter()
        .filter_map(|end| code.find(end));
    let head = &code[..ends.min().unwrap_or(code.len())];
    let words = |text: &str| -> Vec<String> {
        let words = text.split(|c: char| !c.is_alphanumeric() && c != '_' && c != '$');
        words.map(str::to_owned).collect()
    };
    let head = words(head);
    source.lines().any(|line| {
        let line = line.strip_prefix("export ").unwrap_or(line);
        let name = (line.strip_prefix("type ")).or_else(|| line.strip_prefix("interface "));
        name.is_some_and(|rest| words(rest).first().is_some_and(|name| head.contains(name)))
    })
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_code_of_a_component_and_whether_its_type_is_apart() {
        let source = "// 박린 🎨\ntype Props = { a: string };\ntype Other = 1;\n\
            export function One({ a }: Props) {\n  return <b>{a}</b>;\n}\n\
            const Two = ({ a }: { a: string }) => {\n  const b: Other = 1;\n  return b;\n};\n";
        let part = |from: &str, to: &str| {
            let start = source.find(from).unwrap();
            let end = start + source[start..].find(to).unwrap() + to.len();
            let units = |at: usize| source[..at].encode_utf16().count();
            json!({ "start": units(start), "end": units(end) })
        };
        let one = part("One", "\n}");
        assert_eq!(
            code_of(&one, source),
            "export function One({ a }: Props) {\n  return <b>{a}</b>;\n}"
        );
        assert!(has_type_apart(&one, source));
        assert!(!has_type_apart(&part("Two", "\n}"), source));
    }
}
