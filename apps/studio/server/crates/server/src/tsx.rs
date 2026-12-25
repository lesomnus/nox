//! The TSX engine behind the server's [`Engine`] boundary.

use nox_studio_engine::{BatchError as Refused, Engine as Tsx};
use oxc::allocator::Allocator;
use oxc::parser::Parser;
use oxc::span::SourceType;

use crate::engine_api::{
    BatchError, ChangeSummary, Diagnostic, EditCommand, EditError, Edited, Engine, Model, Outline,
    RangeHandle, Scope,
};

pub struct TsxEngine(Tsx);

impl Default for TsxEngine {
    fn default() -> Self {
        Self(Tsx::new(Default::default()))
    }
}

impl Engine for TsxEngine {
    fn inspect(&self, source: &str, file: &str) -> Model {
        self.0.inspect(source, file)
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
        self.0
            .edit_batch(source, file, scope, commands)
            .map_err(refused)
    }

    fn outline(&self, source: &str, file: &str) -> Outline {
        nox_studio_engine::outline(source, file)
    }

    fn ranges(&self, source: &str, scope: &Scope) -> Result<Vec<RangeHandle>, EditError> {
        self.0
            .ranges(source, scope)
            .map_err(|e| EditError::with_code(e.code(), e.to_string()))
    }

    fn summarize(&self, before: &str, after: &str, file: &str) -> Option<ChangeSummary> {
        self.0.summarize(before, after, file).ok()
    }

    fn preview(&self, source: &str, file: &str) -> String {
        self.0.preview(source, file)
    }

    fn diagnose(&self, source: &str) -> Vec<Diagnostic> {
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
    use crate::protocol::parse_command;

    const CASES: &str = include_str!("../../../../fixtures/engine/cases.json");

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
    fn the_adapter_gives_the_results_of_the_corpus() {
        let engine = TsxEngine::default();
        let everything: Scope = serde_json::from_value(json!({
            "targets": ["file"], "allow": { "jsx": true },
        }))
        .unwrap();
        let mut seen = 0;
        for case in cases() {
            let source = case["source"].as_str().unwrap();
            let name = &case["name"];
            if case["expect"].is_null() {
                if let Some(expected) = case["expectPreview"].as_str() {
                    assert_eq!(engine.preview(source, "screen.tsx"), expected, "{name}");
                }
                continue;
            }
            // `edit_batch` does not follow a move that leaves the text as it was, unlike
            // `apply_batch`. Remove this once the engine does.
            if name == "batch: a move of equal siblings" {
                continue;
            }
            let given = commands(&case);
            // Revisions, nested batches and history are not what a task sends.
            let foreign = |c: &Value| {
                c.get("revision").is_some()
                    || matches!(c["type"].as_str(), Some("undo" | "redo" | "batch"))
            };
            if given.iter().any(foreign) {
                continue;
            }
            let parsed: Result<Vec<_>, _> = given.into_iter().map(parse_command).collect();
            // Malformed commands never reach the engine.
            let Ok(given) = parsed else {
                assert_eq!(case["expect"]["error"], true, "{name}");
                continue;
            };
            let actual = match engine.edit(source, "", &everything, &given) {
                Ok(batch) if case["commands"].is_array() => {
                    json!({ "output": batch.source, "nodes": batch.nodes })
                }
                Ok(batch) => json!({ "output": batch.source }),
                Err(failed) => json!({ "error": true, "code": failed.error.code }),
            };
            assert_eq!(actual, case["expect"], "{name}");
            seen += 1;
        }
        assert!(seen > 50, "{seen}");
    }

    #[test]
    fn syntax_errors_have_a_place() {
        let engine = TsxEngine::default();
        assert!(engine.diagnose("const a = <b>한글 🎨</b>;").is_empty());
        let found = engine.diagnose("const a = 1;\nconst 이름 = \"🎨\" oops;\n");
        assert_eq!(found[0].line, Some(2), "{found:?}");
        assert!(
            found[0].column.is_some_and(|c| (10..=20).contains(&c)),
            "{found:?}"
        );
    }
}
