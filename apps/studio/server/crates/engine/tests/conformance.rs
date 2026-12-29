//! Runs the cases recorded from the TypeScript engine.

use nox_studio_engine::{
    Action, Catalog, Command, EditError, Engine, Model, NodeRemap, Project, apply, apply_batch,
    inspect,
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
    #[serde(default)]
    options: Options,
    command: Option<Command>,
    commands: Option<Vec<Command>>,
    expect: Option<Json>,
    expect_model: Option<Json>,
    expect_preview: Option<String>,
    expect_components: Option<Json>,
    expect_file: Option<Json>,
}

/// What the engine knows about the app.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Options {
    file: Option<String>,
    /// The settings of the formatter for the file.
    #[serde(default)]
    format: Json,
    #[serde(default)]
    project: Project,
}

impl Options {
    fn file(&self) -> &str {
        self.file.as_deref().unwrap_or(FILE)
    }

    fn engine(&self) -> Engine {
        let mut catalog = Catalog::default();
        catalog.project = self.project.clone();
        if self.format.is_object() {
            let format = json!({ "default": self.format });
            catalog.format = serde_json::from_value(format).expect("the settings are valid");
        }
        Engine::new(catalog)
    }
}

fn cases() -> Vec<Case> {
    // More of them than the repository keeps, such as from `DUMP=<file> npx vitest run prettier`.
    let others = std::env::var("NOX_ENGINE_CASES").ok();
    let others = others.map(|path| std::fs::read_to_string(path).expect("the file exists"));
    serde_json::from_str(others.as_deref().unwrap_or(CASES)).expect("the cases are valid")
}

fn error(e: EditError) -> Json {
    match &e {
        // The other engine does not say that nothing has the name.
        EditError::UnavailableComponent(Some(reason))
            if reason.starts_with("There is no component") =>
        {
            json!({ "error": true, "code": e.code() })
        }
        // Only the reasons of HTML are the same in both engines.
        EditError::UnavailableComponent(Some(_))
        | EditError::NeedsScope(_)
        | EditError::InvalidSnippet(Some(_))
        | EditError::InvalidName(_)
        | EditError::NameTaken(_)
        | EditError::NotSiblings(_) => {
            json!({ "error": true, "code": e.code(), "message": e.to_string() })
        }
        _ => json!({ "error": true, "code": e.code() }),
    }
}

fn summary(model: &Model) -> Json {
    let mut model = serde_json::to_value(model).expect("a model serializes");
    let model = model.as_object_mut().expect("a model is an object");
    model.retain(|key, _| matches!(key.as_str(), "layers" | "problems" | "empty"));
    Json::from(model.clone())
}

#[test]
fn matches_the_typescript_engine() {
    let cases = cases();
    assert!(cases.len() > 80);
    let mut failures = Vec::new();
    for case in &cases {
        let source = &case.source;
        let (engine, file) = (case.options.engine(), case.options.file());
        let (actual, expected) = match case {
            Case {
                command: Some(command),
                expect_file: Some(expected),
                ..
            } => {
                let Action::Extract {
                    id,
                    name,
                    to,
                    scope,
                    module,
                } = &command.action
                else {
                    panic!("{} is about no file", case.name);
                };
                let range = (id.as_str(), to.as_deref());
                let actual = engine
                    .extract_file(source, file, name, range, module.as_deref(), *scope)
                    .map(|output| json!({ "output": output }));
                (actual.unwrap_or_else(error), expected.clone())
            }
            Case {
                command: Some(command),
                expect: Some(expected),
                ..
            } => {
                let actual = engine
                    .apply(source, file, command)
                    .map(|output| json!({ "output": output }));
                (actual.unwrap_or_else(error), expected.clone())
            }
            Case {
                commands: Some(commands),
                expect: Some(expected),
                ..
            } => {
                let actual = engine
                    .apply_batch(source, file, commands)
                    .map(|(output, nodes)| json!({ "output": output, "nodes": nodes }));
                (actual.unwrap_or_else(error), expected.clone())
            }
            Case {
                expect_model: Some(expected),
                ..
            } => (summary(&engine.inspect(source, file)), expected.clone()),
            Case {
                expect_components: Some(expected),
                ..
            } => {
                let found = engine.inspect(source, file).components;
                (json!(found), expected.clone())
            }
            Case {
                expect_preview: Some(expected),
                ..
            } => (
                engine.preview(source, file).into(),
                expected.as_str().into(),
            ),
            _ => panic!("{} has no expectation", case.name),
        };
        if actual != expected {
            failures.push(format!(
                "## {}\n  expected {expected}\n  actual   {actual}",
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
            for mark in ["data-nox-node", "data-nox-instance"] {
                assert!(!source.contains(mark), "{}", case.name);
            }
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
