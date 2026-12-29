//! The TSX engine behind the server's [`Engine`] boundary.

use std::sync::Arc;

use nox_studio_engine::{
    BatchError as Refused, Catalog, Engine as Tsx, capabilities, is_broken_sheet, is_sheet,
};
use oxc::allocator::Allocator;
use oxc::parser::Parser;
use oxc::span::SourceType;

use crate::engine_api::{
    BatchError, Capability, ChangeSummary, Diagnostic, EditCommand, EditError, Edited, Engine,
    Extraction, LayerScope, Load, Merge, Model, Outline, RangeHandle, Scope,
};

pub struct TsxEngine {
    engine: Tsx,
}

impl TsxEngine {
    /// `catalog` is JSON with what can be edited and how the project formats its files. The default
    /// is the one that comes with the engine.
    pub fn new(catalog: Option<&str>) -> Result<Self, String> {
        let catalog = match catalog {
            Some(json) => Catalog::from_json(json).map_err(|e| e.to_string())?,
            None => Catalog::default(),
        };
        Ok(Self {
            engine: Tsx::new(catalog),
        })
    }
}

impl Default for TsxEngine {
    fn default() -> Self {
        Self {
            engine: Tsx::new(Default::default()),
        }
    }
}

impl Engine for TsxEngine {
    fn inspect(&self, source: &str, file: &str) -> Model {
        self.engine.inspect(source, file)
    }

    fn with_catalog(&self, catalog: &str) -> Result<Arc<dyn Engine>, String> {
        Ok(Arc::new(Self::new(Some(catalog))?))
    }

    fn beside(&self, source: &str, file: &str, load: Load) -> Option<Arc<dyn Engine>> {
        let engine = self.engine.beside(source, file, load)?;
        Some(Arc::new(Self { engine }))
    }

    fn shape(&self, source: &str, file: &str) -> String {
        self.engine.shape(source, file)
    }

    fn edit(
        &self,
        source: &str,
        file: &str,
        scope: &Scope,
        commands: &[EditCommand],
    ) -> Result<Edited, BatchError> {
        let refused = |Refused { index, error }| BatchError {
            index,
            error: EditError::with_code(error.code(), error.to_string()),
        };
        self.engine
            .edit_batch(source, file, scope, commands)
            .map_err(refused)
    }

    fn extract(
        &self,
        source: &str,
        file: &str,
        name: &str,
        range: (&str, Option<&str>),
        module: Option<&str>,
        scope: Option<LayerScope>,
    ) -> Result<String, EditError> {
        self.engine
            .extract_file(source, file, name, range, module, scope)
            .map_err(|e| EditError::with_code(e.code(), e.to_string()))
    }

    fn bring_back(
        &self,
        of: &Extraction,
        (made, now): (&str, &str),
        merge: Merge,
    ) -> Option<String> {
        self.engine.bring_back(of, made, now, merge)
    }

    fn circle(
        &self,
        file: &str,
        (before, after): (&str, &str),
        code: bool,
        load: Load,
    ) -> Option<String> {
        self.engine.circle(file, before, after, code, load)
    }

    fn capabilities(&self, before: &str, after: &str, file: &str) -> Vec<Capability> {
        capabilities(before, after, file)
    }

    fn outline(&self, source: &str, file: &str) -> Outline {
        if is_sheet(file) {
            return Outline {
                file: file.to_owned(),
                revision: crate::workspace::revision(source),
                symbols: Vec::new(),
            };
        }
        nox_studio_engine::outline(source, file)
    }

    fn ranges(&self, source: &str, scope: &Scope) -> Result<Vec<RangeHandle>, EditError> {
        self.engine
            .ranges(source, scope)
            .map_err(|e| EditError::with_code(e.code(), e.to_string()))
    }

    fn summarize(&self, before: &str, after: &str, file: &str) -> Option<ChangeSummary> {
        self.engine.summarize(before, after, file).ok()
    }

    fn preview(&self, source: &str, file: &str) -> String {
        self.engine.preview(source, file)
    }

    fn diagnose(&self, source: &str, file: &str) -> Vec<Diagnostic> {
        if is_sheet(file) {
            let broken = is_broken_sheet(source).then(|| Diagnostic {
                message: "The style sheet has a syntax error.".into(),
                line: None,
                column: None,
            });
            return broken.into_iter().collect();
        }
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, source, SourceType::tsx()).parse();
        let mut found: Vec<_> = parsed
            .diagnostics
            .errors()
            .take(20)
            .map(|error| {
                let at = error.labels.first().map(|l| place(source, l.offset()));
                Diagnostic {
                    message: error.message.to_string(),
                    line: at.map(|(line, _)| line),
                    column: at.map(|(_, column)| column),
                }
            })
            .collect();
        if parsed.fatal_error && found.is_empty() {
            found.push(Diagnostic {
                message: "The file has a syntax error.".into(),
                line: None,
                column: None,
            });
        }
        found
    }
}

/// Line and column of a byte offset, both from 1. The column counts UTF-16 units.
fn place(source: &str, offset: u32) -> (u32, u32) {
    let before = source.get(..offset as usize).unwrap_or(source);
    let line = before.bytes().filter(|b| *b == b'\n').count();
    let column = before
        .rsplit('\n')
        .next()
        .unwrap_or_default()
        .encode_utf16()
        .count();
    let from_one = |n: usize| u32::try_from(n).map_or(u32::MAX, |n| n.saturating_add(1));
    (from_one(line), from_one(column))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    const CASES: &str = include_str!("../../../../fixtures/engine/cases.json");

    const CATALOG: &str = include_str!("../../../../../../tooling/catalog/catalog.json");

    fn cases() -> Vec<Value> {
        serde_json::from_str(CASES).unwrap()
    }

    fn commands(case: &Value) -> Vec<Value> {
        match &case["commands"] {
            Value::Array(commands) => commands.clone(),
            _ => vec![case["command"].clone()],
        }
    }

    #[test]
    fn every_command_of_the_corpus_survives_json() {
        let mut seen = 0;
        for mut command in cases().iter().flat_map(commands) {
            let Some(object) = command.as_object_mut() else {
                continue;
            };
            object.shift_remove("revision");
            let parsed = crate::engine_api::edit(command.clone());
            if command.to_string().contains("\"undo\"") || command["type"] == "redo" {
                assert!(parsed.is_err());
                continue;
            }
            let parsed = parsed.unwrap_or_else(|e| panic!("{command}: {e}"));
            assert_eq!(serde_json::to_value(&parsed).unwrap(), command);
            seen += 1;
        }
        assert!(seen > 50, "{seen}");
    }

    #[test]
    fn the_adapter_gives_the_results_of_the_corpus() {
        let engine = TsxEngine::default();
        let everything: Scope = serde_json::from_value(json!({
            "targets": ["file"], "allow": { "jsx": true },
        }))
        .unwrap();
        let mut seen = 0;
        for case in cases() {
            let options = &case["options"];
            let mut catalog: Value = serde_json::from_str(CATALOG).unwrap();
            if options["project"].is_object() {
                catalog["project"] = options["project"].clone();
            }
            if options["format"].is_object() {
                catalog["format"] = json!({ "default": options["format"] });
            }
            // Building an engine takes longer than most cases.
            let own;
            let engine = if options.is_object() {
                own = TsxEngine::new(Some(&catalog.to_string())).unwrap();
                &own
            } else {
                &engine
            };
            let file = options["file"].as_str().unwrap_or("screen.tsx");
            let source = case["source"].as_str().unwrap();
            let name = &case["name"];
            if case["expect"].is_null() {
                if let Some(expected) = case["expectPreview"].as_str() {
                    assert_eq!(engine.preview(source, file), expected, "{name}");
                }
                continue;
            }
            let given = commands(&case);
            // Revisions and history are not what a task sends.
            let foreign = |c: &Value| {
                c.to_string().contains("\"revision\"")
                    || matches!(c["type"].as_str(), Some("undo" | "redo"))
            };
            if given.iter().any(foreign) {
                continue;
            }
            let parsed: Result<Vec<_>, _> =
                given.into_iter().map(crate::engine_api::edit).collect();
            // Malformed commands never reach the engine.
            let Ok(given) = parsed else {
                assert_eq!(case["expect"]["error"], true, "{name}");
                continue;
            };
            let actual = match engine.edit(source, file, &everything, &given) {
                Ok(batch) if case["commands"].is_array() => {
                    json!({ "output": batch.source, "nodes": batch.nodes })
                }
                Ok(batch) => json!({ "output": batch.source }),
                Err(failed) => {
                    let mut error = json!({ "error": true, "code": failed.error.code });
                    // The reason of HTML goes on to the page and the agent.
                    if case["expect"]["message"].is_string() {
                        error["message"] = json!(failed.error.message);
                    }
                    error
                }
            };
            assert_eq!(actual, case["expect"], "{name}");
            seen += 1;
        }
        assert!(seen > 50, "{seen}");
    }

    #[test]
    fn a_failed_batch_names_its_first_bad_command() {
        let source = "import { Stack, Text } from \"@lesomnus/nox\";\n\
            export const A = () => <Stack gap={8}><Text>a</Text><Text>b</Text></Stack>;\n";
        let engine = TsxEngine::default();
        let scope: Scope = serde_json::from_value(json!({
            "targets": ["file"], "allow": { "jsx": true },
        }))
        .unwrap();
        let set = |value: f64| -> EditCommand {
            let json = json!({ "type": "set", "id": "n0", "name": "gap", "value": value });
            serde_json::from_value(json).unwrap()
        };
        for bad in 0..6 {
            let mut commands: Vec<_> = (0..6).map(|n| set(f64::from(n) + 1.0)).collect();
            commands[bad] = set(-1.0);
            commands[5] = set(-1.0);
            let failed = engine.edit(source, "", &scope, &commands).unwrap_err();
            assert_eq!((failed.index, failed.error.code), (bad, "invalid_value"));
        }
    }

    #[test]
    fn syntax_errors_have_a_place() {
        let engine = TsxEngine::default();
        assert!(
            engine
                .diagnose("const a = <b>한글 🎨</b>;", "a.tsx")
                .is_empty()
        );
        let found = engine.diagnose("const a = 1;\nconst 이름 = \"🎨\" oops;\n", "a.tsx");
        assert_eq!(found[0].line, Some(2), "{found:?}");
        assert!(
            found[0].column.is_some_and(|c| (10..=20).contains(&c)),
            "{found:?}"
        );
    }
}
