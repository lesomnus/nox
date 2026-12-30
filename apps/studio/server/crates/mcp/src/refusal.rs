//! What to do about a refusal. The engine says what is wrong for a person who has the element in
//! front of them. An agent has to know what to call next.

use serde_json::Value;

use crate::opened::View;
use crate::studio::{Failure, list as items};

/// Why a property cannot be set, in words. Anything else in `locked` is its source.
pub const REASONS: [&str; 4] = [
    "Duplicate attribute",
    "Shared component",
    "Shared expression",
    "Spread props",
];

const WHOLE_FILE: &str = "Ask with studio_request_scope and a target that has only the path";

/// One line of code, cut if it is long.
fn short(code: &str) -> String {
    let line = code.split_whitespace().collect::<Vec<_>>().join(" ");
    let bare = line.strip_prefix('{').and_then(|l| l.strip_suffix('}'));
    let line = bare.map_or(line.as_str(), str::trim).to_owned();
    if line.chars().count() <= 80 {
        return line;
    }
    line.chars().take(79).collect::<String>() + "…"
}

fn quoted<'a>(names: impl Iterator<Item = &'a str>) -> String {
    names
        .map(|n| format!("`{n}`"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The properties that a component or an element of HTML takes, by the catalog.
fn accepted<'c>(catalog: &'c Value, layer: &Value) -> Vec<&'c Value> {
    let html = &catalog["html"];
    let project = &catalog["project"];
    // Two files can have a component of the same name.
    let is_app = layer["local"] == true || layer["external"] == true;
    let (all, key, name) = if layer["html"] == true {
        (&html["tags"], "name", &layer["name"])
    } else if layer["local"] == true {
        (&project["locals"], "id", &layer["project"])
    } else if is_app {
        (&project["components"], "id", &layer["project"])
    } else {
        (&catalog["components"], "name", &layer["name"])
    };
    let mut all = items(all).iter().filter(|_| !name.is_null());
    let Some(found) = all.find(|c| c[key] == *name) else {
        return Vec::new();
    };
    let has_looks = layer["html"] == true || found["styled"] == true;
    let common = items(&html["common"]).iter().filter(|_| has_looks);
    items(&found["fields"]).iter().chain(common).collect()
}

/// The property of the catalog whose type a property of the app has: see `like` in
/// `tooling/catalog/model.ts`.
fn described<'c>(field: &'c Value, catalog: &'c Value) -> &'c Value {
    let like = field["like"].as_str().and_then(|like| like.split_once('.'));
    let Some((tag, name)) = like else {
        return field;
    };
    let lists = [&catalog["components"], &catalog["html"]["tags"]];
    let tag = lists.into_iter().flat_map(items).find(|c| c["name"] == tag);
    let own = tag.map(|c| items(&c["fields"])).unwrap_or_default();
    let common = items(&catalog["html"]["common"]);
    let mut all = own.iter().chain(common);
    all.find(|f| f["name"] == name).unwrap_or(field)
}

/// What can be written for a property.
fn values(field: &Value, catalog: &Value) -> Option<String> {
    let field = described(field, catalog);
    let text = |name: &str| field[name].as_str();
    let options = items(&field["options"]);
    if !options.is_empty() {
        let options: Vec<_> = options.iter().map(Value::to_string).collect();
        return Some(format!("one of {}", options.join(", ")));
    }
    let mut takes = Vec::new();
    match text("kind") {
        Some("boolean") => return Some("true or false".into()),
        Some("number" | "space") => takes.push(match text("unit") {
            Some(unit) => format!("a number of {unit}"),
            None => "a number".into(),
        }),
        _ => {}
    }
    let tokens = text("tokens").map_or(&[][..], |kind| items(&catalog["tokens"][kind]));
    let names = tokens.iter().chain(items(&field["keywords"]));
    let names: Vec<_> = names.map(Value::to_string).collect();
    takes.extend((!names.is_empty()).then(|| format!("one of {}", names.join(", "))));
    if field["fractions"] == true {
        takes.push("shares as text such as 2fr 3fr".into());
    } else if field["css"] == true && !takes.is_empty() {
        takes.push("CSS as text".into());
    }
    (!takes.is_empty()).then(|| takes.join(", or "))
}

/// Better words for a refusal of a command. `document` has the version that it was for.
pub fn advice(
    failure: &Failure,
    command: &Value,
    document: &Value,
    shown: Option<&View>,
    catalog: &Value,
) -> Option<String> {
    let text = |name: &str| command[name].as_str().unwrap_or_default();
    let reason = failure.details["reason"].as_str().unwrap_or(&failure.code);
    if let Some(advice) = of_code(reason, failure, command, document) {
        return Some(advice);
    }
    let layers = items(&document["model"]["layers"]);
    let layer = layers.iter().find(|l| l["id"] == command["id"])?;
    let scope = shown.and_then(|s| s.scope_of(layer));
    of_layer(reason, command, layer, scope, catalog).or_else(|| {
        let id = text("id");
        let name = layer["name"].as_str().unwrap_or_default();
        match reason {
            "not_container" => Some(format!(
                "{id} is {name}, which takes no children{}. Name the container and an `index` instead.",
                if text("type") == "paste" || text("type") == "insert" { " here" } else { "" },
            )),
            _ => None,
        }
    })
}

fn of_code(reason: &str, failure: &Failure, command: &Value, document: &Value) -> Option<String> {
    let text = |name: &str| command[name].as_str().unwrap_or_default();
    match (reason, text("type")) {
        ("unknown_symbol", "add_state" | "add_function" | "add_const") => {
            let known = items(&document["model"]["components"]).iter();
            let known: Vec<_> = known.filter_map(|c| c["name"].as_str()).collect();
            if known.contains(&text("component")) {
                return None;
            }
            Some(format!(
                "`component` is the component of this file that gets it, and there is none called {}. The file has: {}. To make a new component of elements that are on the screen, use `extract`.",
                text("component"),
                known.join(", "),
            ))
        }
        ("invalid_snippet", "replace_declaration" | "replace_range") => Some(format!(
            "{} It cannot bring another declaration along: add that with `add_function` or `add_const`, or make a component of elements with `extract`.",
            failure.message,
        )),
        ("out_of_scope", "add_function" | "add_const") if command["component"].is_null() => {
            Some(format!(
                "{} Something new at the top level needs the whole file. {WHOLE_FILE}, or name the component that gets it.",
                failure.message,
            ))
        }
        ("out_of_scope", "extract") => Some(format!(
            "The component {} would be a new part of the file, so the task needs the whole file. Send it without `dry_run`, and Studio asks the person for that.",
            text("name"),
        )),
        ("out_of_scope", "expose") => Some(format!(
            "{} A new property needs the whole component and the type of its props. Send it without `dry_run`, and Studio asks the person for that. {WHOLE_FILE}, if it has asked already.",
            failure.message,
        )),
        ("unknown_property" | "invalid_path", "expose") if text("name") == "content" => {
            Some(format!(
                "{} has no text of its own that could become a property: it has nothing inside, or something else next to the text. Use `children` as `name` and `as` for all that is inside, or name the element that has the text.",
                text("id"),
            ))
        }
        ("out_of_scope" | "operation_denied" | "import_denied", _) => Some(format!(
            "{} If the request needs it, ask with studio_request_scope.",
            failure.message,
        )),
        _ => None,
    }
}

fn of_layer(
    reason: &str,
    command: &Value,
    layer: &Value,
    scope: Option<&str>,
    catalog: &Value,
) -> Option<String> {
    let text = |name: &str| command[name].as_str().unwrap_or_default();
    let id = text("id");
    let name = if command["type"] == "class" {
        "className"
    } else {
        text("name")
    };
    let kind = layer["name"].as_str().unwrap_or_default();
    let is_rule = id.starts_with('r');
    let fields = items(&layer["fields"]);
    let field = fields.iter().find(|f| f["name"] == name);
    if let ("locked_property" | "shared_node", Some(scope)) = (reason, scope)
        && command["scope"].is_null()
    {
        return Some(format!(
            "{id} is one element in the code that shows several times. If every copy should change, add \"scope\": \"{scope}\" to the command. If only one should, that needs code."
        ));
    }
    match reason {
        "unsupported_command" if is_rule => Some(format!(
            "A rule of a style sheet only takes `set` and `unset` of its declarations, `remove`, and `rule` for a new one. {} of {kind} has to be done by the person.",
            text("type"),
        )),
        "not_child" | "shared_node" => {
            let why = layer["placement"]["reason"].as_str()?;
            Some(format!(
                "{id} is where code puts it: {why}. A design command cannot change that. Use a code command on the code around it, such as `replace_range` with its node ID."
            ))
        }
        "unknown_property" if is_rule => {
            let css = name.chars().fold(String::new(), |css, c| {
                if c.is_ascii_uppercase() {
                    css + "-" + &c.to_ascii_lowercase().to_string()
                } else {
                    css + &c.to_string()
                }
            });
            Some(if css == name {
                format!(
                    "Studio cannot set `{name}` in a style sheet. Tell the person, or do it with a property of the component."
                )
            } else {
                format!("A style sheet has names of CSS: use `{css}` instead of `{name}`.")
            })
        }
        "unknown_property" => {
            // The model leaves out most of what nobody has set.
            let all = fields.iter().chain(accepted(catalog, layer));
            let mut known: Vec<_> = Vec::new();
            for name in all.filter_map(|f| f["name"].as_str()) {
                if name != "data-nox-name" && !known.contains(&name) {
                    known.push(name);
                }
            }
            // Such as a property of a component that somebody has changed a moment ago.
            if known.contains(&name) {
                return Some(format!(
                    "Studio does not know yet what `{name}` of {kind} takes, so `set` cannot change it on {id}. Write it with `set_attribute`."
                ));
            }
            let takes = if known.is_empty() {
                "Nothing of it can be set.".to_owned()
            } else {
                format!("It takes {}.", quoted(known.into_iter()))
            };
            let inside = if name == "content" {
                " `content` is only there where an element has text and nothing else in it. Otherwise change the element with the text."
            } else {
                ""
            };
            Some(format!(
                "{id} is {kind}, which has no property `{name}` to set. {takes}{inside}"
            ))
        }
        "required_property" => Some(format!(
            "{kind} needs `{name}`, so {id} cannot be without it. Give it another value with `set`."
        )),
        "invalid_value" if command["type"] == "class" => Some(
            "Every item of `add` and `remove` is one class, without a space: [\"p-4\", \"gap-2\"]."
                .into(),
        ),
        "invalid_value" | "invalid_css" => {
            let own = accepted(catalog, layer);
            let own = own.into_iter().find(|f| f["name"] == name);
            // A part of a value, such as a rule of `below`, takes something else than the whole.
            let is_whole = command["path"].is_null();
            let takes = values(field.or(own).filter(|_| is_whole)?, catalog)
                .or_else(|| values(own?, catalog))?;
            Some(format!("`{name}` of {kind} takes {takes}."))
        }
        "locked_property" => {
            if let Some(why) = layer["locked"].as_str() {
                return Some(if is_rule {
                    format!(
                        "`{kind}` cannot be changed: {why}. Studio edits only rules with one class as their selector, such as `.card`, which stand in no other rule than one `@media`. Tell the person what to change there, or do it with a property of the component."
                    )
                } else {
                    format!(
                        "{id} cannot be changed: {why}. Use a code command on it, or tell the person."
                    )
                });
            }
            let lock = field?["locked"].as_str()?;
            Some(if is_rule || REASONS.contains(&lock) {
                format!("`{name}` of {id} cannot be set: {lock}.")
            } else {
                format!(
                    "`{name}` of {id} is set by code: `{}`. Change it with `set_attribute`, or change what the code reads.",
                    short(lock),
                )
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refused(reason: &str, value: &str, layer: Value, catalog: &Value) -> String {
        let command = json!({ "type": "set", "id": "x0", "name": "look", "value": value });
        of_layer(reason, &command, &layer, None, catalog).unwrap_or_default()
    }

    #[test]
    fn never_says_that_a_component_has_no_property_that_it_takes() {
        let card = |file: &str, name: &str| {
            json!({
                "id": format!("/{file}#Card"), "name": "Card", "fields": [{ "name": name }],
            })
        };
        let locals = [card("other", "look"), card("page", "title")];
        let catalog = json!({ "project": { "locals": locals } });
        let layer = |project: &str| json!({ "name": "Card", "local": true, "project": project });
        // Another file has a component with the same name.
        let told = refused("unknown_property", "a", layer("/page#Card"), &catalog);
        assert_eq!(
            told,
            "x0 is Card, which has no property `look` to set. It takes `title`."
        );
        let told = refused("unknown_property", "a", layer("/other#Card"), &catalog);
        assert!(told.starts_with("Studio does not know yet"), "{told}");
        assert!(told.contains("`set_attribute`"), "{told}");
    }

    #[test]
    fn lists_what_a_property_with_the_type_of_another_takes() {
        let catalog = crate::content::parsed(None);
        let fields = json!([{ "name": "look", "kind": "color", "like": "Text.color" }]);
        let layer = json!({ "name": "Card", "local": true, "fields": fields });
        let told = refused("invalid_value", "a", layer, &catalog);
        assert!(told.contains("\"success\""), "{told}");
    }
}
