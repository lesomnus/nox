//! Runs the cases recorded from the TypeScript engine.

use nox_studio_engine::{
    Command, EditError, Model, NodeRemap, apply, apply_batch, inspect, preview,
};
use serde::Deserialize;
use serde_json::{Value as Json, json};

const CASES: &str = include_str!("../../../../fixtures/engine/cases.json");
const FILE: &str = "screen.tsx";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Case {
    name: String,
    source: String,
    command: Option<Command>,
    commands: Option<Vec<Command>>,
    expect: Option<Json>,
    expect_model: Option<Json>,
    expect_preview: Option<String>,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(CASES).expect("cases.json is valid")
}

fn error(e: EditError) -> Json {
    json!({ "error": true, "code": e.code() })
}

/// Fields without a value or a lock only repeat the catalog.
fn summary(model: &Model) -> Json {
    let mut model = serde_json::to_value(&model.layers).expect("layers serialize");
    for layer in model.as_array_mut().into_iter().flatten() {
        let layer = layer.as_object_mut().expect("a layer is an object");
        layer.remove("opening");
        let fields = layer["fields"].as_array_mut().expect("fields is an array");
        fields.retain(|f| f.get("value").is_some() || f.get("locked").is_some());
        for field in fields {
            let field = field.as_object_mut().expect("a field is an object");
            field.retain(|key, _| matches!(key.as_str(), "name" | "value" | "locked"));
        }
    }
    json!({ "layers": model })
}

#[test]
fn matches_the_typescript_engine() {
    let cases = cases();
    assert!(cases.len() > 80);
    let mut failures = Vec::new();
    for case in &cases {
        let source = &case.source;
        let (actual, expected) = match case {
            Case {
                command: Some(command),
                expect: Some(expected),
                ..
            } => {
                let actual = apply(source, command).map(|output| json!({ "output": output }));
                (actual.unwrap_or_else(error), expected.clone())
            }
            Case {
                commands: Some(commands),
                expect: Some(expected),
                ..
            } => {
                let actual = apply_batch(source, commands)
                    .map(|(output, nodes)| json!({ "output": output, "nodes": nodes }));
                (actual.unwrap_or_else(error), expected.clone())
            }
            Case {
                expect_model: Some(expected),
                ..
            } => (summary(&inspect(source, FILE)), expected.clone()),
            Case {
                expect_preview: Some(expected),
                ..
            } => (preview(source, FILE).into(), expected.as_str().into()),
            _ => panic!("{} has no expectation", case.name),
        };
        if actual != expected {
            failures.push(format!(
                "{}\n  expected {expected}\n  actual   {actual}",
                case.name
            ));
        }
    }
    assert!(
        failures.is_empty(),
        "{} of {} cases differ:\n{}",
        failures.len(),
        cases.len(),
        failures.join("\n")
    );
}

#[test]
fn an_unchanged_save_is_identical() {
    for case in cases() {
        let Ok((source, nodes)) = apply_batch(&case.source, &[]) else {
            continue;
        };
        assert_eq!(source, case.source, "{}", case.name);
        assert!(
            nodes
                .iter()
                .all(|NodeRemap { from, to }| to.as_ref() == Some(from)),
            "{}",
            case.name
        );
    }
}

#[test]
fn preview_annotations_never_reach_the_output() {
    for case in cases() {
        let commands = case.commands.or(case.command.map(|c| vec![c]));
        if let Ok((source, _)) = apply_batch(&case.source, &commands.unwrap_or_default()) {
            assert!(!source.contains("data-nox-node"), "{}", case.name);
            assert!(!source.contains("__nox"), "{}", case.name);
        }
    }
}

#[test]
fn models_and_commands_survive_json() {
    for case in cases() {
        let model = inspect(&case.source, FILE);
        let json = serde_json::to_string(&model).expect("a model serializes");
        assert_eq!(
            serde_json::from_str::<Model>(&json).expect("a model deserializes"),
            model
        );
    }
    let command =
        json!({ "revision": "abc", "type": "set", "id": "n0", "name": "gap", "value": 8 });
    let parsed: Command = serde_json::from_value(command.clone()).expect("a command deserializes");
    assert_eq!(
        serde_json::to_value(&parsed).expect("a command serializes"),
        command
    );
}

#[test]
fn a_deep_snippet_fits_on_the_stack_of_a_request() {
    let source = "import { Box } from \"@lesomnus/nox\";\nexport default () => <Box></Box>;\n";
    let paste = |snippet: String| {
        let command = json!({ "type": "paste", "id": "n0", "source": snippet });
        apply(source, &serde_json::from_value(command).unwrap())
    };
    let nested = format!("{}{}", "<Box>".repeat(200), "</Box>".repeat(200));
    assert!(paste(nested).is_ok());
    assert!(paste("<Box>".repeat(400)).is_err());
    assert!(paste("<Box>".repeat(100_000)).is_err());
}
