//! Runs the cases of the Code and Source API.

use std::collections::{HashMap, HashSet};

use nox_studio_engine::{
    Allow, Catalog, ChangeKind, CodeAction, CodeCommand, CodeError, EditCommand, Engine,
    RangeHandle, RangeKind, Scope, Symbol, Target, edit_batch, edit_code, inspect, outline, ranges,
    replace,
};
use serde::Deserialize;
use serde_json::{Value as Json, json};

const CASES: &str = include_str!("../../../../fixtures/engine/code/cases.json");
const FILE: &str = "screen.tsx";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Corpus {
    /// Sources and scopes that several cases use by name.
    sources: HashMap<String, String>,
    scopes: HashMap<String, Json>,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Case {
    name: String,
    source: String,
    scope: Json,
    /// A `replace_range` names its range as `kind symbol` or `element n0`. An `id:` is taken as is.
    commands: Vec<Json>,
    /// Where the ranges come from, if not the source and scope of the edit.
    ranges_from: Option<From>,
    /// The settings of the formatter for the file.
    #[serde(default)]
    format: Json,
    expect: Json,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct From {
    source: Option<String>,
    scope: Option<Json>,
}

impl Corpus {
    fn load() -> Self {
        serde_json::from_str(CASES).expect("cases.json is valid")
    }

    fn source<'a>(&'a self, name: &'a str) -> &'a str {
        self.sources.get(name).map_or(name, String::as_str)
    }

    fn scope(&self, scope: &Json) -> Scope {
        let named = scope.as_str().map(|name| &self.scopes[name]);
        serde_json::from_value(named.unwrap_or(scope).clone()).expect("a scope is valid")
    }

    fn commands(&self, case: &Case) -> Vec<EditCommand> {
        let from = case.ranges_from.as_ref();
        let source = from.and_then(|f| f.source.as_deref());
        let source = self.source(source.unwrap_or(&case.source));
        let scope = from.and_then(|f| f.scope.as_ref());
        let scope = self.scope(scope.unwrap_or(&case.scope));
        let commands = case.commands.iter().cloned().map(|mut command| {
            if command["type"] == "replace_range" {
                let wanted = command["range"].as_str().expect("a range is a string");
                command["range"] = match wanted.strip_prefix("id:") {
                    Some(id) => id.into(),
                    None => find_range(source, &scope, wanted).into(),
                };
            }
            serde_json::from_value(command).unwrap_or_else(|e| panic!("{}: {e}", case.name))
        });
        commands.collect()
    }
}

fn find_range(source: &str, scope: &Scope, wanted: &str) -> String {
    let handles = ranges(source, scope).expect("the source is valid");
    let handle = handles.iter().find(|handle| {
        let kind = json!(handle.kind);
        let name = match handle.kind {
            RangeKind::Element => handle.node.as_deref().unwrap_or_default(),
            _ => &handle.symbol,
        };
        wanted == format!("{} {name}", kind.as_str().unwrap_or_default())
    });
    let handle = handle.unwrap_or_else(|| panic!("there is no range {wanted}"));
    handle.id.clone()
}

fn run(corpus: &Corpus, case: &Case) -> Json {
    let source = corpus.source(&case.source);
    let scope = corpus.scope(&case.scope);
    let mut catalog = Catalog::default();
    if case.format.is_object() {
        let format = json!({ "default": case.format });
        catalog.format = serde_json::from_value(format).expect("the settings are valid");
    }
    match Engine::new(catalog).edit_batch(source, FILE, &scope, &corpus.commands(case)) {
        Ok(edited) => {
            let mut summary = json!(edited.summary);
            let summary = summary.as_object_mut().expect("a summary is an object");
            assert_eq!(summary.shift_remove("file"), Some(FILE.into()));
            summary.retain(|_, value| *value != json!([]) && *value != json!(0));
            json!({ "output": edited.source, "summary": summary })
        }
        Err(e) if case.commands.len() == 1 => json!({ "error": e.error.code() }),
        Err(e) => json!({ "error": e.error.code(), "index": e.index }),
    }
}

#[test]
fn matches_the_corpus() {
    let corpus = Corpus::load();
    let mut actuals = Vec::new();
    let mut failures = Vec::new();
    for case in &corpus.cases {
        let actual = run(&corpus, case);
        if actual != case.expect {
            failures.push(format!(
                "{}\n  expected {}\n  actual   {actual}",
                case.name, case.expect
            ));
        }
        actuals.push(actual);
    }
    if let Ok(path) = std::env::var("RECORD") {
        std::fs::write(path, json!(actuals).to_string()).unwrap();
    }
    assert!(corpus.cases.len() >= 80);
    assert!(
        failures.is_empty(),
        "{} of {} cases differ:\n{}",
        failures.len(),
        corpus.cases.len(),
        failures.join("\n")
    );
}

fn everything() -> Scope {
    Scope {
        targets: vec![Target::File],
        allow: Allow {
            jsx: true,
            logic: true,
        },
        imports: vec!["*".into()],
    }
}

/// Enough randomness for a test that has to fail the same way twice.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }

    fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len())]
    }
}

fn sources() -> Vec<String> {
    let mut sources: Vec<_> = Corpus::load().sources.into_iter().collect();
    sources.sort();
    sources.into_iter().map(|(_, source)| source).collect()
}

/// Names and texts of all symbols, parts after their owner.
fn symbols(source: &str) -> Vec<(String, String)> {
    fn add(source: &str, symbols: &[Symbol], all: &mut Vec<(String, String)>) {
        for symbol in symbols {
            let text = &source[symbol.range.start..symbol.range.end];
            all.push((symbol.name.clone(), text.into()));
            add(source, &symbol.children, all);
        }
    }
    let mut all = Vec::new();
    add(source, &outline(source, FILE).symbols, &mut all);
    all
}

#[test]
fn a_replacement_changes_nothing_outside_its_range() {
    let sources = sources();
    let mut random = Random(0x9e37_79b9_7f4a_7c15);
    let mut done = HashMap::new();
    // The layout of JSX can put parentheses around it.
    let bare = |text: &str| text.replace([' ', '\r', '\n', '(', ')'], "");
    for _ in 0..400 {
        let source = random.pick(&sources);
        let handles = ranges(source, &everything()).unwrap();
        let handle = random.pick(&handles);
        let old = &source[handle.range.start..handle.range.end];
        let text = match handle.kind {
            RangeKind::Body if old.starts_with('{') => {
                let bodies = ["{}", "{\n  /* } */ return `}${1}`;\n}", "{ \"👍 }\"; }"];
                random.pick(&bodies).to_string()
            }
            RangeKind::Body => random.pick(&["1", "[`}`, 가]", "{ }"]).to_string(),
            RangeKind::Jsx | RangeKind::Element => {
                let elements = ["<b />", "<p onClick={() => { '}' }}>} 👍</p>"];
                random.pick(&elements).replace("} 👍", "👍")
            }
            // The same declaration with other white space around it.
            _ => format!(" {old}{}", random.pick(&["", " ", "\n", "\n\n"])),
        };
        let name = if handle.kind == RangeKind::Element {
            handle.symbol.as_str()
        } else {
            handle.symbol.split('.').next().unwrap_or_default()
        };
        match replace(source, FILE, &everything(), handle, &text) {
            Ok(edited) => {
                let before = &source[..handle.range.start];
                let after = &source[handle.range.end..];
                let wanted = format!("{before}{text}{after}");
                if matches!(handle.kind, RangeKind::Jsx | RangeKind::Element) {
                    assert_eq!(bare(&edited.source), bare(&wanted));
                } else {
                    assert_eq!(edited.source, wanted);
                }
                assert!(
                    edited
                        .summary
                        .symbols_changed
                        .iter()
                        .all(|s| s.name == name || s.name.starts_with(&format!("{name}."))),
                    "{:?} is not in {name}",
                    edited.summary
                );
                *done.entry(format!("{:?}", handle.kind)).or_insert(0) += 1;
            }
            Err(e) => assert_eq!(e, CodeError::BoundaryEscape, "{handle:?} {text}"),
        }
    }
    assert_eq!(done.len(), 6, "{done:?}");
    assert!(done.values().sum::<i32>() > 300, "{done:?}");
}

/// An element given as code gets the layout that the design command for it has, which Prettier
/// checks.
#[test]
fn an_element_as_code_is_laid_out_like_a_pasted_one() {
    let cases: Json =
        serde_json::from_str(include_str!("../../../../fixtures/engine/cases.json")).unwrap();
    let code = r#"<Text size="sm" weight="bold">Pasted text</Text>"#;
    let imports = |source: &str| {
        let end = source.rfind("from \"@lesomnus/nox\"").unwrap_or(0);
        source[..end].to_owned()
    };
    let mut sources: Vec<&str> = (cases.as_array().unwrap().iter())
        .filter_map(|case| case["source"].as_str())
        .filter(|source| source.contains("import { ") && !source.contains(" as "))
        .collect();
    sources.sort_unstable();
    sources.dedup();
    let mut compared = 0;
    for source in sources {
        for layer in inspect(source, FILE).layers {
            let paste = json!({ "type": "paste", "id": layer.id, "source": code });
            let paste = serde_json::from_value(paste).unwrap();
            let Ok(pasted) = nox_studio_engine::apply(source, &paste) else {
                continue;
            };
            // An import that was missing is up to whoever gives code.
            if imports(&pasted) != imports(source) {
                continue;
            }
            let insert = CodeAction::InsertJsx {
                id: layer.id.clone(),
                index: None,
                code: code.into(),
            };
            let Ok(inserted) = edit_code(source, FILE, &everything(), &insert.into()) else {
                panic!("{} in {source}", layer.id);
            };
            assert_eq!(inserted.source, pasted, "{} in {source}", layer.id);
            compared += 1;
        }
    }
    assert!(compared > 100, "{compared}");
}

/// Random code, most of it wrong. Whatever is accepted must stay inside the handler.
#[test]
fn hostile_code_never_leaves_its_target() {
    const TOKENS: &[&str] = &[
        "{",
        "}",
        "(",
        ")",
        "`",
        "\"",
        "'",
        "/*",
        "*/",
        "//",
        "\n",
        ";",
        "<b>",
        "</b>",
        "<b/>",
        "${",
        "a",
        " ",
        "=>",
        "function f()",
        "const a = 1",
        "return",
        "import \"x\"",
        "import(\"x\")",
        "export",
        "/",
        "=",
        ",",
        "가",
        "👍",
        "\\",
        "<!--",
        "-->",
        "\u{2028}",
        "\r",
        "@a",
        "?",
        ":",
        "[",
        "]",
        "async",
        "await a",
        "\0",
        "\u{feff}",
        "#!",
        "<",
        ">",
        "&",
        "class A",
        "require",
    ];
    let source = &Corpus::load().sources["card"];
    let scope = Scope {
        targets: vec![Target::Component("ProfileCard".into())],
        allow: Allow {
            jsx: true,
            logic: true,
        },
        imports: Vec::new(),
    };
    let start = source.find("  const label").unwrap();
    let end = source.find("// The other card").unwrap();
    let mut random = Random(42);
    let mut accepted = 0;
    for round in 0..3000 {
        let count = 1 + random.below(7);
        let noise: String = (0..count).map(|_| *random.pick(TOKENS)).collect();
        let symbol = "ProfileCard.rename".to_string();
        let component = Some("ProfileCard".to_string());
        let action = match round % 6 {
            0 => CodeAction::ReplaceBody {
                symbol,
                code: format!("{{{noise}}}"),
            },
            1 => CodeAction::ReplaceDeclaration {
                symbol,
                code: format!("const rename = () => {{{noise}}}"),
            },
            2 => CodeAction::SetAttribute {
                id: "n0".into(),
                name: "a".into(),
                code: noise,
            },
            3 => CodeAction::InsertJsx {
                id: "n0".into(),
                index: Some(random.below(3)),
                code: format!("<i>{noise}</i>"),
            },
            4 => CodeAction::AddFunction {
                component,
                code: format!("const added = () => {{{noise}}}"),
                after: None,
            },
            _ => CodeAction::AddConst {
                component,
                code: format!("const added = {noise}"),
                after: Some("label".into()),
            },
        };
        let Ok(edited) = edit_code(source, FILE, &scope, &action.clone().into()) else {
            continue;
        };
        accepted += 1;
        let output = &edited.source;
        assert!(output.starts_with(&source[..start]), "{action:?}");
        assert!(output.ends_with(&source[end..]), "{action:?}");
        let names = |source: &str| {
            let symbols = outline(source, FILE).symbols;
            symbols.into_iter().map(|s| s.name).collect::<Vec<_>>()
        };
        assert_eq!(names(output), names(source), "{action:?}");
        assert!(edited.summary.imports_added.is_empty(), "{action:?}");
    }
    assert!(accepted > 150, "{accepted}");
}

#[test]
fn the_summary_names_every_symbol_that_differs() {
    let corpus = Corpus::load();
    for case in &corpus.cases {
        let source = corpus.source(&case.source);
        let commands = corpus.commands(case);
        let Ok(edited) = edit_batch(source, FILE, &corpus.scope(&case.scope), &commands) else {
            continue;
        };
        let (before, after) = (symbols(source), symbols(&edited.source));
        let changes = &edited.summary.symbols_changed;
        let told: HashSet<_> = changes
            .iter()
            .map(|c| (c.name.as_str(), c.change))
            .collect();
        for (name, text) in &after {
            let old = before.iter().find(|(old, _)| old == name);
            let told = |change| told.contains(&(name.as_str(), change));
            if name.starts_with("import:") {
                continue;
            }
            match old {
                None => assert!(told(ChangeKind::Added), "{}: {name}", case.name),
                Some((_, old)) if old == text => {
                    assert!(!told(ChangeKind::Modified), "{}: {name}", case.name);
                }
                Some(_) => {
                    let part = changes
                        .iter()
                        .any(|c| c.name.starts_with(&format!("{name}.")));
                    assert!(told(ChangeKind::Modified) || part, "{}: {name}", case.name);
                }
            }
        }
        for (name, _) in &before {
            if !name.starts_with("import:") && !after.iter().any(|(new, _)| new == name) {
                let told = told.contains(&(name.as_str(), ChangeKind::Removed));
                assert!(told, "{}: {name}", case.name);
            }
        }
    }
}

/// Elements and `inspect` have to agree on IDs, which are computed in two places.
#[test]
fn element_ranges_have_the_ids_of_inspect() {
    #[derive(Deserialize)]
    struct Design {
        source: String,
    }
    const DESIGN: &str = include_str!("../../../../fixtures/engine/cases.json");
    let design: Vec<Design> = serde_json::from_str(DESIGN).unwrap();
    let design = design.into_iter().map(|case| case.source);
    let mut compared = 0;
    for source in design.chain(sources()) {
        let Ok(handles) = ranges(&source, &everything()) else {
            continue;
        };
        let elements: HashMap<_, _> = handles
            .iter()
            .filter_map(|h| Some((h.node.clone()?, h.range)))
            .collect();
        for layer in inspect(&source, FILE).layers {
            // Elements outside of any declaration belong to no symbol.
            let Some(range) = elements.get(&layer.id) else {
                continue;
            };
            let text = &source[range.start..range.end];
            assert!(text.starts_with('<'), "{} {text}", layer.id);
            let length = text.encode_utf16().count();
            assert_eq!(length, layer.end - layer.start, "{} {text}", layer.id);
            compared += 1;
        }
    }
    assert!(compared > 100, "{compared}");
}

#[test]
fn a_changed_handle_is_refused() {
    let source = &Corpus::load().sources["card"];
    let handles = ranges(source, &everything()).unwrap();
    let handle = handles.iter().find(|h| h.kind == RangeKind::Body).unwrap();
    let try_with = |handle: &RangeHandle| {
        let result = replace(source, FILE, &everything(), handle, "{}");
        result.map(|_| ()).map_err(|e| e.code())
    };
    assert_eq!(try_with(handle), Ok(()));
    let mut wider = handle.clone();
    wider.range.end += 1;
    assert_eq!(try_with(&wider), Err("unknown_range"));
    let mut older = handle.clone();
    older.revision = "0".into();
    assert_eq!(try_with(&older), Err("stale_range"));
}

/// A stack overflow would end the server, so it has to be impossible rather than caught.
#[test]
fn deep_nesting_is_refused_without_overflowing() {
    let source = &Corpus::load().sources["card"];
    let set = |code: String| {
        let action = CodeAction::SetAttribute {
            id: "n0".into(),
            name: "title".into(),
            code,
        };
        edit_code(source, FILE, &everything(), &action.into())
    };
    for (open, middle, close) in [
        ("!", "a", ""),
        ("(", "a", ")"),
        ("[", "", "]"),
        ("a=>", "a", ""),
        ("a+", "a", ""),
        ("a?a:", "a", ""),
        ("<b>", "", "</b>"),
        ("{a:", "a", "}"),
        ("`${", "a", "}`"),
    ] {
        let count = 60_000 / (open.len() + close.len());
        let code = [&open.repeat(count), middle, &close.repeat(count)].concat();
        assert!(set(code).is_err(), "{open}");
    }
    // What is accepted can be read again on a normal stack.
    let deep = (1..1000)
        .rev()
        .find_map(|depth| set("[".repeat(depth) + &"]".repeat(depth)).ok());
    let deep = deep.unwrap();
    assert!(deep.source.matches('[').count() > 100);
    assert_eq!(inspect(&deep.source, FILE).layers.len(), 4);
    assert_eq!(outline(&deep.source, FILE).symbols.len(), 6);
}

#[test]
fn an_outline_names_the_parts_of_a_component() {
    let corpus = Corpus::load();
    let names = |source: &str| -> Vec<String> {
        let symbols = symbols(&corpus.sources[source]);
        symbols.into_iter().map(|(name, _)| name).collect()
    };
    assert_eq!(
        names("stateful"),
        [
            "import:@lesomnus/nox",
            "import:react",
            "import:./holder",
            "LIMIT",
            "ProfileCard",
            "ProfileCard.open",
            "ProfileCard.label",
            "ProfileCard.rename",
            "ProfileCard.jsx",
            "OtherCard",
            "OtherCard.rename",
            "OtherCard.jsx",
            "save",
        ]
    );
    assert_eq!(
        names("wrapped"),
        [
            "import:react",
            "import:@lesomnus/nox",
            "Icon",
            "Icon.jsx",
            "Menu",
            "Menu.ref",
            "Menu.useEffect#1",
            "Menu.useEffect#2",
            "Menu.close",
            "Menu.jsx",
            "default",
        ]
    );
    let json = json!(outline(&corpus.sources["stateful"], FILE));
    let card = &json["symbols"][4];
    assert_eq!(card["kind"], "component");
    let kinds = card["children"].as_array().unwrap().iter();
    let kinds: Vec<_> = kinds.map(|c| c["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["state", "constant", "handler", "jsx"]);
    assert_eq!(card["children"][0]["bindings"], json!(["open", "setOpen"]));
    assert!(outline("export const = 1", FILE).symbols.is_empty());
}

#[test]
fn commands_and_scopes_survive_json() {
    let corpus = Corpus::load();
    for case in &corpus.cases {
        for command in &case.commands {
            let parsed: EditCommand = serde_json::from_value(command.clone()).unwrap();
            assert_eq!(json!(parsed), *command, "{}", case.name);
        }
    }
    assert!(serde_json::from_value::<EditCommand>(json!({ "type": "add_import" })).is_err());
    assert!(serde_json::from_value::<EditCommand>(json!({ "type": "run" })).is_err());
    assert!(serde_json::from_value::<Scope>(json!({ "allow": { "exec": true } })).is_err());
}

#[test]
fn every_design_command_can_join_a_batch() {
    let source = "import { Stack, Text } from \"@lesomnus/nox\";\n\
        export function Card() {\n  return (\n    <Stack gap={8}>\n      <Text>a</Text>\n      \
        <Stack>\n        <Text>b</Text>\n      </Stack>\n    </Stack>\n  );\n}\n";
    let scope: Scope = serde_json::from_value(json!({
        "targets": ["file"], "allow": { "jsx": true, "logic": true }, "imports": ["*"],
    }))
    .unwrap();
    let run = |commands: Json| {
        let commands: Vec<EditCommand> = serde_json::from_value(commands).unwrap();
        edit_batch(source, FILE, &scope, &commands)
    };
    let edited = run(json!([
        { "type": "unset", "id": "n0", "name": "gap" },
        { "type": "batch", "commands": [
            { "type": "reparent", "id": "n1", "parent": "n2", "index": 0 },
            { "type": "wrap", "id": "n3", "name": "Box" },
        ]},
        { "type": "set_attribute", "id": "n3", "name": "onClick", "code": "() => {}" },
        { "type": "duplicate", "id": "n1" },
        { "type": "remove", "id": "n1" },
        { "type": "insert", "id": "n0", "name": "Text", "index": 0 },
    ]))
    .unwrap();
    let expected = "import { Stack, Text, Box } from \"@lesomnus/nox\";\n\
        export function Card() {\n  return (\n    <Stack>\n      <Text>Text</Text>\n      \
        <Stack>\n        <Text>a</Text>\n        <Box padding=\"md\">\n          \
        <Text onClick={() => {}}>b</Text>\n        </Box>\n      </Stack>\n    </Stack>\n  );\n}\n";
    assert_eq!(edited.source, expected);
    let to: Vec<_> = edited.nodes.iter().map(|n| n.to.as_deref()).collect();
    assert_eq!(to, [Some("n0"), None, Some("n2"), Some("n5")]);
    assert!(edited.summary.bytes_changed > 0);

    let stale = json!([{ "type": "batch", "commands": [
        { "type": "remove", "id": "n1", "revision": "old" },
    ]}]);
    assert_eq!(run(stale).unwrap_err().error.code(), "stale_revision");
}

#[test]
fn a_new_property_needs_the_whole_component_and_nothing_else() {
    let source = "type Props = { gap?: number };\n\
        export function Card({ gap = 8 }: Props) {\n  return <p title={`${gap}`}>Hello</p>;\n}\n";
    let expose = |targets: Json, allow: Json| {
        let scope: Scope =
            serde_json::from_value(json!({ "targets": targets, "allow": allow })).unwrap();
        let command = json!({ "type": "expose", "id": "h0", "name": "content", "as": "text" });
        let commands = [serde_json::from_value(command).unwrap()];
        edit_batch(source, "", &scope, &commands)
            .map(|edited| edited.source)
            .map_err(|e| e.error.code())
    };
    let expected = "type Props = { gap?: number; text?: string };\n\
        export function Card({ gap = 8, text = \"Hello\" }: Props) {\n  \
        return <p title={`${gap}`}>{text}</p>;\n}\n";
    let jsx = json!({ "jsx": true });
    assert_eq!(expose(json!(["file"]), jsx.clone()).unwrap(), expected);
    // The type of the props is outside of these.
    for target in [json!({ "component": "Card" }), json!({ "jsx": "Card" })] {
        assert_eq!(
            expose(json!([target]), jsx.clone()),
            Err("out_of_scope"),
            "{target}"
        );
    }
    assert_eq!(expose(json!(["file"]), json!({})), Err("operation_denied"));
}

/// Parentheses around JSX belong to its layout, but the code next to it does not.
#[test]
fn the_layout_of_an_edit_needs_no_permission_for_logic() {
    let scope = |targets: Json, allow: Json| -> Scope {
        serde_json::from_value(json!({ "targets": targets, "allow": allow })).unwrap()
    };
    let insert = |source: &str, scope: &Scope| {
        let command = json!({ "type": "insert", "id": "n0", "name": "Text" });
        let commands = [serde_json::from_value(command).unwrap()];
        edit_batch(source, "", scope, &commands).map_err(|e| e.error.code())
    };
    let source = "import { Stack, Text } from \"@lesomnus/nox\";\n\
        export const Card = () => <Stack gap={8} />;\n";
    let expected = "import { Stack, Text } from \"@lesomnus/nox\";\n\
        export const Card = () => (\n  <Stack gap={8}>\n    <Text>Text</Text>\n  </Stack>\n);\n";
    for target in [
        json!("file"),
        json!({ "component": "Card" }),
        json!({ "jsx": "Card" }),
    ] {
        let edited = insert(source, &scope(json!([target]), json!({ "jsx": true })));
        assert_eq!(edited.expect("jsx is allowed").source, expected, "{target}");
        let denied = insert(source, &scope(json!([target]), json!({ "logic": true })));
        assert_eq!(denied.err(), Some("operation_denied"));
    }
    let other = scope(json!([{ "component": "Other" }]), json!({ "jsx": true }));
    assert_eq!(insert(source, &other).err(), Some("out_of_scope"));
}

/// Whoever may only change JSX cannot hide a change of the code around it behind parentheses.
#[test]
fn code_next_to_parentheses_is_logic() {
    let scope: Scope = serde_json::from_value(json!({
        "targets": ["file"], "allow": { "jsx": true },
    }))
    .unwrap();
    let source = "export const Card = () => { return open && (<p>a</p>); };\n";
    let replace = |code: &str| {
        let command = json!({ "type": "replace_declaration", "symbol": "Card", "code": code });
        let commands = [serde_json::from_value(command).unwrap()];
        edit_batch(source, "", &scope, &commands)
            .map(|e| e.source)
            .map_err(|e| e.error.code())
    };
    let code = |inner: &str| format!("const Card = () => {{ return {inner}; }};");
    for fine in ["open && <p>a</p>", "open && (\n  <p>b</p>\n)"] {
        let output = replace(&code(fine)).expect(fine);
        assert!(output.contains(fine), "{output}");
    }
    for logic in [
        "(<p>a</p>)",
        "open && f(<p>a</p>)",
        "open && (g(), <p>a</p>)",
        "open && (/* c */ <p>a</p>)",
        "open || (<p>a</p>)",
        "open && ((<p>a</p>), g)",
    ] {
        assert_eq!(replace(&code(logic)), Err("operation_denied"), "{logic}");
    }
}

/// What code gets as its layout. Prettier checks the outputs in `code-layout.test.ts`, which also
/// says how to make new ones.
#[test]
fn matches_the_layouts() {
    let own = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../fixtures/engine/code/layout.json"
    );
    let file = std::env::var("CODE_LAYOUT").unwrap_or_else(|_| own.into());
    let mut cases: Vec<Json> =
        serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    let update = std::env::var("UPDATE_CODE_LAYOUT").is_ok();
    for case in &mut cases {
        let source = case["source"].as_str().unwrap();
        let mut catalog = Catalog::default();
        catalog.format = serde_json::from_value(json!({ "default": case["format"] })).unwrap();
        let mut command = case["command"].clone();
        if command["type"] == "replace_range" {
            // A fragment has none, which is refused.
            let handles = ranges(source, &everything()).unwrap();
            let is_wanted = |handle: &&RangeHandle| {
                handle.kind == RangeKind::Element
                    && handle.node.as_deref() == command["range"].as_str()
            };
            if let Some(found) = handles.iter().find(is_wanted) {
                command["range"] = found.id.clone().into();
            }
        }
        let command: EditCommand = serde_json::from_value(command).unwrap();
        let edited = Engine::new(catalog).edit_batch(source, FILE, &everything(), &[command]);
        let output = edited.ok().map(|edited| edited.source);
        let case = case.as_object_mut().unwrap();
        if update {
            case.shift_remove("output");
            case.extend(output.map(|output| ("output".into(), output.into())));
        } else {
            assert_eq!(case.get("output").and_then(Json::as_str), output.as_deref());
        }
    }
    if update {
        let text = serde_json::to_string_pretty(&cases).unwrap();
        std::fs::write(file, text + "\n").unwrap();
    }
}

fn command(action: CodeAction) -> EditCommand {
    CodeCommand::from(action).into()
}

fn insert_jsx(code: &str) -> EditCommand {
    let id = "n0".into();
    command(CodeAction::InsertJsx {
        id,
        index: None,
        code: code.into(),
    })
}

const PAGE: &str = r#"import { Stack } from "@lesomnus/nox";

export function Page() {
  return <Stack />;
}
"#;

fn may_write_jsx() -> Scope {
    Scope {
        imports: Vec::new(),
        ..everything()
    }
}

#[test]
fn code_gets_the_import_of_a_component_of_nox() {
    // No permission for imports is needed, like for the design command.
    let edited = edit_batch(
        PAGE,
        FILE,
        &may_write_jsx(),
        &[insert_jsx("<Box><Text>One</Text></Box>")],
    );
    let edited = edited.unwrap();
    assert!(
        edited
            .source
            .starts_with(r#"import { Stack, Box, Text } from "@lesomnus/nox";"#),
        "{}",
        edited.source
    );
    assert_eq!(edited.summary.imports_added.len(), 2);

    // What the import makes known is held to the catalog as well.
    let error = edit_batch(
        PAGE,
        FILE,
        &may_write_jsx(),
        &[insert_jsx("<Box onOpenChange={3} />")],
    );
    assert_eq!(error.unwrap_err().error.code(), "unknown_attribute");
}

#[test]
fn code_cannot_name_a_component_that_is_nowhere() {
    let refused =
        |commands: &[EditCommand]| edit_batch(PAGE, FILE, &everything(), commands).unwrap_err();
    let error = refused(&[insert_jsx("<Text />"), insert_jsx("<Buton />")]);
    assert_eq!((error.index, error.error.code()), (1, "unknown_component"));
    let message = error.error.to_string();
    assert!(message.contains("called Buton"), "{message}");
    assert!(message.contains("Did you mean Button"), "{message}");
    assert!(
        message.contains("The file has Stack, Text, Page."),
        "{message}"
    );
    let error = refused(&[insert_jsx("<Bage />")]).error.to_string();
    assert!(error.contains("Did you mean Badge"), "{error}");
    // There is an arrangement of that name as well, and the component is meant.
    assert!(!error.contains("nox.preset.badge"), "{error}");
    let error = refused(&[insert_jsx("<Pric />")]).error.to_string();
    assert!(error.contains("Did you mean Price"), "{error}");
    assert!(
        error.contains("Price is an arrangement: use `insert` with nox.preset.price."),
        "{error}"
    );
    let error = refused(&[insert_jsx("<Card />")]).error.to_string();
    assert!(error.contains("`insert` with nox.preset.card"), "{error}");
    let error = refused(&[insert_jsx("<menu.Item />")]);
    assert_eq!(error.error.code(), "unknown_component");
    let body = CodeAction::ReplaceBody {
        symbol: "Page".into(),
        code: "{ return <Rows />; }".into(),
    };
    assert_eq!(refused(&[command(body)]).error.code(), "unknown_component");
}

#[test]
fn a_later_command_can_declare_what_code_names() {
    let rows = CodeAction::AddFunction {
        component: None,
        code: "function Rows() { return <Stack />; }".into(),
        after: None,
    };
    let import = CodeAction::AddImport {
        module: "./card".into(),
        name: "Card".into(),
        alias: None,
        type_only: false,
    };
    let commands = [
        insert_jsx("<Rows />"),
        insert_jsx("<Card />"),
        command(rows),
        command(import),
    ];
    let edited = edit_batch(PAGE, FILE, &everything(), &commands).unwrap();
    assert!(!edited.source.contains("Stack, Card"), "{}", edited.source);

    // A parameter is a declaration too, and what was wrong before is not about this edit.
    let broken = PAGE.replace("<Stack />", "<Stack><Lost /></Stack>");
    let code = "{([Text] as const).map((Item) => <Item key=\"a\" />)}<b />";
    let code = format!("<Stack>{code}</Stack>");
    let edited = edit_batch(&broken, FILE, &everything(), &[insert_jsx(&code)]);
    assert!(edited.is_ok(), "{edited:?}");
}

#[test]
fn a_design_command_tells_an_unknown_component_from_one_without_a_place() {
    let insert = |name: &str| {
        let command = json!({ "type": "insert", "id": "n0", "name": name });
        let command: EditCommand = serde_json::from_value(command).unwrap();
        let error = edit_batch(PAGE, FILE, &everything(), &[command]);
        error.unwrap_err().error.to_string()
    };
    let message = insert("Buton");
    assert!(message.contains("no component called Buton"), "{message}");
    assert!(message.contains("Button"), "{message}");
}

fn wrapped(content: &str, name: &str, start: usize, end: Option<usize>) -> String {
    let page = |content: &str| {
        format!("export function Page() {{\n  return (\n    <p>{content}</p>\n  );\n}}\n")
    };
    let wrap = command(CodeAction::WrapText {
        id: "h0".into(),
        name: name.into(),
        start: Some(start),
        end,
        code: r##"<a href="#"></a>"##.into(),
    });
    match edit_batch(&page(content), FILE, &may_write_jsx(), &[wrap]) {
        Ok(edited) => {
            let (_, rest) = edited.source.split_once("<p>").unwrap();
            rest.split_once("</p>").unwrap().0.into()
        }
        Err(e) => e.error.code().into(),
    }
}

#[test]
fn a_text_gets_an_element_around_it() {
    let all = |content| wrapped(content, "content", 0, None);
    assert_eq!(all("Ada"), r##"<a href="#">Ada</a>"##);
    assert_eq!(all("R&amp;D"), r##"<a href="#">R&amp;D</a>"##);
    assert_eq!(all("{\"a < b\"}"), r##"<a href="#">{"a < b"}</a>"##);
    let part = |content, start, end| wrapped(content, "content", start, Some(end));
    assert_eq!(
        part("See the docs now", 4, 12),
        r##"See <a href="#">the docs</a> now"##
    );
    // Spaces at the ends are not part of a link.
    assert_eq!(
        part("See the docs now", 3, 13),
        r##"See <a href="#">the docs</a> now"##
    );
    assert_eq!(part("a &amp; b", 2, 3), r##"a <a href="#">&amp;</a> b"##);
    assert_eq!(
        part("{\"See docs now\"}", 4, 8),
        r##"{"See "}<a href="#">docs</a>{" now"}"##
    );
    // A line break next to a tag is no space.
    assert_eq!(
        part("\n      See\n      docs\n      now\n    ", 4, 8),
        "\n      See{\" \"}\n      <a href=\"#\">docs</a>{\" \"}\n      now\n    "
    );
    assert_eq!(
        wrapped("One <b>two</b> three", "content.2", 1, Some(6)),
        r##"One <b>two</b> <a href="#">three</a>"##
    );
    for (start, end) in [(3, 4), (4, 4), (0, 99)] {
        assert_eq!(part("See docs", start, end), "invalid_value");
    }
    // Code goes in as a whole, with the words around it.
    assert_eq!(all("{name}"), r##"<a href="#">{name}</a>"##);
    assert_eq!(
        all("\n      Hi {name}!\n    "),
        "\n      <a href=\"#\">Hi {name}!</a>\n    "
    );
    assert_eq!(part("{name}", 0, 2), "locked_property");
    assert_eq!(all("Hi <b>{name}</b>"), "locked_property");
    assert_eq!(all("{is && <b>A</b>}"), "locked_property");
}
