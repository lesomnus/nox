//! What an agent can read without a running server.

use serde_json::{Value, json};

const GUIDE: &str = include_str!("guide.md");
const CATALOG: &str = include_str!("../../../../../../tooling/catalog/catalog.json");
const COMPOSITION: &str = include_str!("../../../../../../docs/component-composition.md");
const CODE_API: &str = include_str!("../../engine/CODE_API.md");

pub const INSTRUCTIONS: &str = "Edits React screens built with @lesomnus/nox through Nox Studio. A person delegates a task to you in Studio; studio_task shows it. Read before you edit, stay inside the scope of the task, and end it with studio_commit or studio_cancel. The resource nox://guide explains the workflow, the edit commands and how to compose components.";

struct Resource {
    uri: &'static str,
    name: &'static str,
    description: &'static str,
    mime: &'static str,
    text: &'static str,
}

const RESOURCES: [Resource; 4] = [
    Resource {
        uri: "nox://guide",
        name: "How to edit a Nox screen",
        description: "The workflow, the edit commands and the composition rules. Read this first.",
        mime: "text/markdown",
        text: GUIDE,
    },
    Resource {
        uri: "nox://catalog",
        name: "Component catalog",
        description: "Every component with its properties, the design tokens and the presets. studio_catalog returns parts of it.",
        mime: "application/json",
        text: CATALOG,
    },
    Resource {
        uri: "nox://docs/component-composition",
        name: "Composable components",
        description: "The parts of the larger components and how to arrange them.",
        mime: "text/markdown",
        text: COMPOSITION,
    },
    Resource {
        uri: "nox://docs/code-api",
        name: "Code and Source API",
        description: "Every code command in detail, with the reasons for refusals.",
        mime: "text/markdown",
        text: CODE_API,
    },
];

pub fn resources() -> Vec<Value> {
    let view = |r: &Resource| {
        json!({
            "uri": r.uri,
            "name": r.name,
            "description": r.description,
            "mimeType": r.mime,
            "size": r.text.len(),
        })
    };
    RESOURCES.iter().map(view).collect()
}

pub fn read(uri: &str) -> Option<Value> {
    let found = RESOURCES.iter().find(|r| r.uri == uri)?;
    Some(json!({ "uri": uri, "mimeType": found.mime, "text": found.text }))
}

pub fn prompts() -> Vec<Value> {
    vec![json!({
        "name": "edit_nox_screen",
        "title": "Edit a Nox screen",
        "description": "Works on the task that was delegated in Nox Studio.",
        "arguments": [{
            "name": "request",
            "description": "What to change. Omit it to take the summary of the task.",
            "required": false,
        }],
    })]
}

pub fn prompt(params: &Value) -> Option<Value> {
    if params["name"] != "edit_nox_screen" {
        return None;
    }
    let request = params["arguments"]["request"]
        .as_str()
        .unwrap_or("Do what the summary of my current Nox Studio task says.");
    Some(json!({
        "description": "Works on the task that was delegated in Nox Studio.",
        "messages": [{
            "role": "user",
            "content": { "type": "text", "text": format!("{GUIDE}\n## Request\n\n{request}\n") },
        }],
    }))
}

/// Names of all components, or the full entries of some. `own` is the catalog of the workspace.
pub fn catalog(names: &[&str], own: Option<&str>) -> Result<Value, String> {
    let mut catalog: Value =
        serde_json::from_str(own.unwrap_or(CATALOG)).map_err(|e| e.to_string())?;
    let list = |value: &Value| value.as_array().cloned().unwrap_or_default();
    let mut components = list(&catalog["components"]);
    let of_app = list(&catalog["project"]["components"]);
    components.extend(of_app.iter().cloned());
    if names.is_empty() {
        let brief = |c: &Value| {
            let fields = c["fields"].as_array().cloned().unwrap_or_default();
            let properties: Vec<_> = fields.iter().map(|f| f["name"].clone()).collect();
            json!({ "name": c["name"], "container": c["container"], "properties": properties })
        };
        let preset = |p: &Value| json!({ "name": p["name"], "component": p["component"] });
        let presets = catalog["presets"].as_array().cloned().unwrap_or_default();
        let presets: Vec<_> = presets.iter().map(preset).collect();
        return Ok(json!({
            "module": catalog["module"],
            "tokens": catalog["tokens"].take(),
            "components": components.iter().map(brief).collect::<Vec<_>>(),
            "presets": presets,
            "project": of_app.iter().map(|c| json!({ "id": c["id"], "name": c["name"] })).collect::<Vec<_>>(),
        }));
    }
    let presets = list(&catalog["presets"]);
    let (mut found, mut sources) = (Vec::new(), Vec::new());
    for name in names {
        // A preset that is a component goes by the name of that, and has nothing to add.
        let named = |p: &&Value| p["id"] == *name && p["name"] == *name;
        if let Some(preset) = presets.iter().find(named) {
            let component = preset["component"].as_str().unwrap_or_default();
            let source = preset["template"].as_str().unwrap_or_default();
            let source = source.replace("{tag}", component);
            sources.push(json!({ "name": name, "component": component, "source": source }));
            continue;
        }
        let component = components
            .iter()
            .find(|c| c["name"] == *name || c["id"] == *name);
        let mut component = component
            .ok_or_else(|| format!("The catalog has no {name}."))?
            .clone();
        if let Some(view) = component.as_object_mut() {
            view.shift_remove("omitted");
        }
        found.push(component);
    }
    let mut view = json!({ "tokens": catalog["tokens"].take(), "components": found });
    if !sources.is_empty() {
        view["presets"] = json!(sources);
    }
    Ok(view)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_handlers_of_a_component_and_the_source_of_a_preset() {
        let found = catalog(&["Dialog", "nox.preset.text-field"], None).unwrap_or_default();
        let dialog = &found["components"][0];
        assert_eq!(dialog["events"]["onClose"]["signature"], "() => void");
        assert_eq!(dialog["bindings"]["open"]["type"], "boolean");
        assert_eq!(dialog["omitted"], Value::Null);
        let preset = &found["presets"][0];
        let source = preset["source"].as_str().unwrap_or_default();
        assert!(source.starts_with("<FormField"), "{preset}");
        assert!(catalog(&["Nothing"], None).is_err());
    }
}
