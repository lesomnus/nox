//! The TSX engine behind the server's [`Engine`] boundary.

use nox_studio_engine::{Command, EditError as Refusal, Engine as Tsx};
use oxc::allocator::Allocator;
use oxc::ast::ast::*;
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType, Span};

use crate::engine_api::{
    Batch, BatchError, DesignCommand, Diagnostic, EditError, Engine, Model, leaves,
};

/// The attribute `preview` adds in front of all others.
const MARK: &str = "data-nox-node";

pub struct TsxEngine(Tsx);

impl Default for TsxEngine {
    fn default() -> Self {
        Self(Tsx::new(Default::default()))
    }
}

fn refused(refusal: Refusal) -> EditError {
    EditError::with_code(refusal.code(), refusal.to_string())
}

impl TsxEngine {
    fn run(&self, source: &str, commands: &[Command]) -> Result<Batch, Refusal> {
        let (source, nodes) = self.0.apply_batch(source, commands)?;
        Ok(Batch { source, nodes })
    }

    /// The first command that fails. Commands apply in order, so everything longer than a failing
    /// prefix fails as well.
    fn culprit(&self, source: &str, commands: &[Command]) -> usize {
        let (mut good, mut bad) = (0, commands.len());
        while bad - good > 1 {
            let middle = good + (bad - good) / 2;
            if self.run(source, &commands[..middle]).is_ok() {
                good = middle;
            } else {
                bad = middle;
            }
        }
        good
    }
}

impl Engine for TsxEngine {
    fn inspect(&self, source: &str, file: &str) -> Model {
        self.0.inspect(source, file)
    }

    fn apply(&self, source: &str, command: &DesignCommand) -> Result<String, EditError> {
        self.apply_batch(source, std::slice::from_ref(command))
            .map(|batch| batch.source)
            .map_err(|failed| failed.error)
    }

    fn apply_batch(&self, source: &str, commands: &[DesignCommand]) -> Result<Batch, BatchError> {
        // The server has compared the revision already.
        let commands: Vec<Command> = commands.iter().map(|c| Command::from(c.clone())).collect();
        self.run(source, &commands).map_err(|refusal| BatchError {
            index: self.culprit(source, &commands),
            error: refused(refusal),
        })
    }

    fn components(&self, source: &str, command: &DesignCommand) -> Result<Vec<String>, EditError> {
        let marked = self.0.preview(source, "");
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &marked, SourceType::tsx()).parse();
        if parsed.fatal_error || parsed.diagnostics.has_errors() {
            return Err(refused(Refusal::Syntax));
        }
        let ids = leaves(command)
            .into_iter()
            .flat_map(|command| match command {
                // An insert may also extend the import from Nox. That is not a component.
                DesignCommand::Set { id, .. }
                | DesignCommand::Unset { id, .. }
                | DesignCommand::Insert { id, .. }
                | DesignCommand::Unwrap { id }
                | DesignCommand::Retag { id, .. }
                | DesignCommand::Paste { id, .. }
                | DesignCommand::Duplicate { id }
                | DesignCommand::Remove { id } => vec![id],
                DesignCommand::Wrap { id, to, .. } => {
                    [Some(id), to.as_ref()].into_iter().flatten().collect()
                }
                DesignCommand::Move { id, to } | DesignCommand::Reparent { id, parent: to, .. } => {
                    vec![id, to]
                }
                DesignCommand::Batch { .. } | DesignCommand::Undo | DesignCommand::Redo => vec![],
            });
        let mut names = Vec::new();
        for id in ids {
            let mut marks = Marks {
                id,
                found: Vec::new(),
            };
            marks.visit_program(&parsed.program);
            // A second match means that the file itself uses the attribute.
            let [at] = marks.found[..] else {
                return Err(refused(Refusal::UnknownNode));
            };
            let name = parsed
                .program
                .body
                .iter()
                .find(|statement| contains(statement.span(), at))
                .and_then(|statement| component(statement, at))
                .ok_or_else(|| EditError::new("This node is outside every component."))?;
            if !names.contains(&name) {
                names.push(name);
            }
        }
        Ok(names)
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
                message: refused(Refusal::Syntax).message,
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

fn contains(span: Span, at: u32) -> bool {
    span.start <= at && at < span.end
}

/// Where the marked elements start.
struct Marks<'i> {
    id: &'i str,
    found: Vec<u32>,
}

impl<'a> Visit<'a> for Marks<'_> {
    fn visit_jsx_opening_element(&mut self, it: &JSXOpeningElement<'a>) {
        if let Some(JSXAttributeItem::Attribute(first)) = it.attributes.first()
            && let JSXAttributeName::Identifier(name) = &first.name
            && name.name == MARK
            && let Some(JSXAttributeValue::StringLiteral(value)) = &first.value
            && value.value.as_str() == Some(self.id)
        {
            self.found.push(it.span.start);
        }
        walk::walk_jsx_opening_element(self, it);
    }
}

/// The name of the top-level function, class or variable that contains `at`.
fn component(statement: &Statement, at: u32) -> Option<String> {
    match statement {
        Statement::ExportDefaultDeclaration(it) => {
            let id = match &it.declaration {
                ExportDefaultDeclarationKind::FunctionDeclaration(it) => it.id.as_ref(),
                ExportDefaultDeclarationKind::ClassDeclaration(it) => it.id.as_ref(),
                _ => None,
            };
            Some(id.map_or_else(|| "default".into(), |id| id.name.to_string()))
        }
        Statement::ExportDeclaration(it) => declared(&it.declaration, at),
        _ => declared(statement.as_declaration()?, at),
    }
}

fn declared(declaration: &Declaration, at: u32) -> Option<String> {
    let id = match declaration {
        Declaration::FunctionDeclaration(it) => it.id.as_ref()?,
        Declaration::ClassDeclaration(it) => it.id.as_ref()?,
        Declaration::VariableDeclaration(it) => {
            let variable = it.declarations.iter().find(|d| contains(d.span, at))?;
            match &variable.id {
                BindingPattern::BindingIdentifier(id) => id,
                _ => return None,
            }
        }
        _ => return None,
    };
    Some(id.name.to_string())
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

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
            let given = commands(&case);
            // Revisions are the server's part, and history has its own operations.
            let foreign = |c: &Value| {
                c.get("revision").is_some() || matches!(c["type"].as_str(), Some("undo" | "redo"))
            };
            if given.iter().any(foreign) {
                continue;
            }
            let given: Vec<DesignCommand> = serde_json::from_value(Value::Array(given)).unwrap();
            let actual = match engine.apply_batch(source, &given) {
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
    fn a_failed_batch_names_its_first_bad_command() {
        let source = "import { Stack, Text } from \"@lesomnus/nox\";\n\
            export const A = () => <Stack gap={8}><Text>a</Text><Text>b</Text></Stack>;\n";
        let engine = TsxEngine::default();
        let set = |value: f64| DesignCommand::Set {
            id: "n0".into(),
            name: "gap".into(),
            value: crate::engine_api::Scalar::Number(value),
        };
        for bad in 0..6 {
            let mut commands: Vec<_> = (0..6).map(|n| set(f64::from(n) + 1.0)).collect();
            commands[bad] = set(-1.0);
            commands[5] = set(-1.0);
            let failed = engine.apply_batch(source, &commands).unwrap_err();
            assert_eq!((failed.index, failed.error.code), (bad, "invalid_value"));
        }
    }

    #[test]
    fn commands_are_attributed_to_top_level_components() {
        let source = r#"import { Stack, Text } from "@lesomnus/nox";
const text = 'data-nox-node="n1"';
function Card() { function Inner() { return <Text>1</Text> } return <Stack><Inner /></Stack> }
export const Badge = () => <Text>2</Text>, Tag = () => <Text>3</Text>;
export class Panel { render() { return <Text>4</Text> } }
const stray = [<Text>5</Text>];
export default () => <Stack><Text>6</Text></Stack>;
"#;
        let engine = TsxEngine::default();
        let of = |id: &str| {
            engine.components(
                source,
                &DesignCommand::Insert {
                    id: id.into(),
                    name: "Text".into(),
                    index: None,
                },
            )
        };
        let expected = [
            "Card", "Card", "Badge", "Tag", "Panel", "stray", "default", "default",
        ];
        for (index, name) in expected.iter().enumerate() {
            assert_eq!(of(&format!("n{index}")).unwrap(), [*name], "n{index}");
        }
        assert_eq!(of("n8").unwrap_err().code, "unknown_node");
        let across = DesignCommand::Move {
            id: "n0".into(),
            to: "n2".into(),
        };
        assert_eq!(
            engine.components(source, &across).unwrap(),
            ["Card", "Badge"]
        );
        // A file that forges the mark cannot redirect a scoped edit.
        let forged = r#"import { Text } from "@lesomnus/nox";
function A() { return <Text>a</Text> }
function B() { return <div data-nox-node="n0" /> }"#;
        let edit = DesignCommand::Insert {
            id: "n0".into(),
            name: "Text".into(),
            index: None,
        };
        assert!(engine.components(forged, &edit).is_err());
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
