use nox_studio_engine::{Action, Catalog, Engine, Value};

const CUSTOM: &str = r#"{
  "module": "@acme/ui",
  "spacing": { "tight": 1 },
  "components": [
    { "name": "Row", "container": true, "fields": [{ "name": "gap", "kind": "space" }] },
    { "name": "Rule", "container": false, "fields": [] }
  ],
  "presets": [{ "name": "Rule", "template": "<{tag} />" }]
}"#;

#[test]
fn edits_with_a_catalog_supplied_at_runtime() {
    let engine = Engine::new(Catalog::from_json(CUSTOM).expect("a valid catalog"));
    let source = "import { Row } from \"@acme/ui\";\nexport default () => <Row></Row>;\n";
    let set = Action::Set {
        id: "n0".into(),
        name: "gap".into(),
        value: Value::Text("tight".into()),
        path: Vec::new(),
        scope: None,
    };
    let insert = Action::Insert {
        id: "n0".into(),
        name: "Rule".into(),
        index: None,
        scope: None,
        slot: None,
    };
    let (output, _) = engine
        .apply_batch(source, "", &[set.into(), insert.into()])
        .expect("both edits apply");
    assert_eq!(
        output,
        "import { Row, Rule } from \"@acme/ui\";\nexport default () => (\n  <Row gap=\"tight\">\n    <Rule />\n  </Row>\n);\n"
    );
    assert!(
        nox_studio_engine::inspect(source, "row.tsx")
            .layers
            .iter()
            .all(|layer| layer.external)
    );
}

#[test]
fn rejects_an_unusable_catalog() {
    assert!(Catalog::from_json("{}").is_err());
    let missing = CUSTOM.replace(r#""kind": "space""#, r#""kind": "choice""#);
    assert!(Catalog::from_json(&missing).is_err());
}
