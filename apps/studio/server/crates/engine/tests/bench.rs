//! Times the engine on large generated screens. Prints the numbers with `cargo test --release
//! --test bench -- --nocapture`. The limits only catch an accidental return to quadratic work.

use std::time::{Duration, Instant};

use nox_studio_engine::{Command, Layer, apply_batch, inspect, preview};
use serde_json::json;

/// A screen of cards with `elements` Nox elements, formatted the way Prettier does.
fn screen(elements: usize) -> String {
    let mut source = String::from(
        "import { Box, Button, Stack, Text } from \"@lesomnus/nox\";\n\nexport default function Screen() {\n  return (\n    <Stack gap={8}>\n",
    );
    for card in 0..(elements - 1) / 5 {
        source += &format!(
            "      <Box padding=\"md\" radius=\"lg\" background=\"surface\">\n        <Stack\n          direction=\"row\"\n          align=\"center\"\n          gap={{12}}\n          below={{{{ width: 480, direction: \"column\" }}}}\n        >\n          <Text variant=\"heading\">Card {card}</Text>\n          <Text variant=\"muted\" lines={{2}}>\n            A description that is long enough to need a second line in the source\n            of this file.\n          </Text>\n          <Button type=\"button\">Open</Button>\n        </Stack>\n      </Box>\n"
        );
    }
    source + "    </Stack>\n  );\n}\n"
}

/// The median of several runs.
fn time<T>(run: impl Fn() -> T) -> Duration {
    let mut times: Vec<Duration> = (0..9)
        .map(|_| {
            let start = Instant::now();
            std::hint::black_box(run());
            start.elapsed()
        })
        .collect();
    times.sort();
    times[times.len() / 2]
}

#[test]
fn large_screens() {
    for elements in [501, 2001] {
        let source = screen(elements);
        let layers = inspect(&source, "screen.tsx").layers.len();
        assert_eq!(layers, elements);
        let model = serde_json::to_string(&inspect(&source, "screen.tsx")).expect("a model");
        let command: Command = serde_json::from_value(
            json!({ "type": "set", "id": format!("n{}", elements / 2 / 5 * 5 + 2), "name": "gap", "value": 16 }),
        )
        .expect("a command");
        let inspecting = time(|| inspect(&source, "screen.tsx"));
        let serializing = time(|| serde_json::to_value(inspect(&source, "screen.tsx")));
        let marking = time(|| preview(&source, "screen.tsx"));
        let editing =
            time(|| apply_batch(&source, std::slice::from_ref(&command)).expect("it applies"));
        println!(
            "{elements} elements, {} KB of source: inspect {inspecting:?}, inspect and serialize {serializing:?}, preview {marking:?}, set {editing:?}, model {} KB, preview {} KB",
            source.len() / 1024,
            model.len() / 1024,
            preview(&source, "screen.tsx").len() / 1024,
        );
        assert!(editing < Duration::from_secs(5));
    }
}

/// A value that the layer can have.
fn value_for(layer: &Layer, text: &str) -> serde_json::Value {
    let (name, value) = match layer.name.as_str() {
        "Stack" => ("gap", json!(20)),
        "Box" => ("padding", json!("lg")),
        _ => ("content", json!(text)),
    };
    json!({ "type": "set", "id": layer.id, "name": name, "value": value })
}

/// Several hundred layers are one selection, and one press of a key changes all of them.
#[test]
fn large_batches() {
    let source = screen(2001);
    let (mut set, mut remove) = (Vec::new(), Vec::new());
    for layer in &inspect(&source, "screen.tsx").layers {
        set.push(value_for(layer, "Another text"));
        if layer.name == "Button" {
            remove.push(json!({ "type": "remove", "id": layer.id }));
        }
    }
    set.truncate(2000);
    for (what, commands) in [("set", set), ("remove", remove)] {
        let commands: Vec<Command> = (commands.into_iter())
            .map(|c| serde_json::from_value(c).expect("a command"))
            .collect();
        let start = Instant::now();
        let (after, _) = apply_batch(&source, &commands).expect("it applies");
        let took = start.elapsed();
        println!("{what} {} at once: {took:?}", commands.len());
        assert_ne!(after, source);
        assert!(took < Duration::from_secs(5), "{what} took {took:?}");
    }
}

/// One after another, as if each of them was a batch of its own.
fn one_by_one(source: &str, commands: &[Command]) -> (String, Vec<Option<String>>) {
    let mut now = source.to_owned();
    let ids: Vec<_> = inspect(source, "")
        .layers
        .into_iter()
        .map(|l| l.id)
        .collect();
    let mut places: Vec<_> = ids.iter().cloned().map(Some).collect();
    for command in commands {
        let mut command = serde_json::to_value(command).expect("a command");
        let at = ids
            .iter()
            .position(|id| command["id"] == **id)
            .expect("a layer");
        command["id"] = json!(places[at]);
        let command: Command = serde_json::from_value(command).expect("a command");
        let (next, nodes) = apply_batch(&now, &[command]).expect("it applies");
        for place in &mut places {
            let to = nodes.iter().find(|n| Some(&n.from) == place.as_ref());
            *place = to.and_then(|n| n.to.clone());
        }
        now = next;
    }
    (now, places)
}

/// Only a line by hand that is too long on the way and not at the end is laid out one by one.
#[test]
fn changes_at_once_are_the_same_as_one_by_one() {
    let source = screen(61)
        // On one line, too long for one, and laid out by hand.
        .replace("<Text variant=\"heading\">Card 3</Text>", "<Text\n    variant=\"heading\">Card 3</Text>")
        .replace("    </Stack>\n  );", "      <Box><Text>One</Text><Text>Two</Text></Box>\n      <Box radius=\"md\" background=\"canvas\"><Text>Three</Text></Box>\n    </Stack>\n  );");
    let layers = inspect(&source, "").layers;
    let mut kinds: Vec<Vec<serde_json::Value>> = vec![Vec::new(); 6];
    for (i, layer) in layers.iter().enumerate() {
        let id = &layer.id;
        kinds[0].push(value_for(layer, "x"));
        kinds[1].push(value_for(
            layer,
            "A text that makes this line much longer than it was before",
        ));
        if layer.name == "Box" {
            kinds[1].push(json!({ "type": "set", "id": id, "name": "maxWidth", "value": "calc(100% - 20px)" }));
            kinds[1].push(json!({ "type": "set", "id": id, "name": "minHeight", "value": "calc(100% - 20px)" }));
        }
        match layer.name.as_str() {
            "Text" if i % 3 > 0 => kinds[2].push(json!({ "type": "remove", "id": id })),
            "Button" => kinds[2].push(json!({ "type": "remove", "id": id })),
            "Box" => {
                kinds[3].push(json!({ "type": "remove", "id": id }));
                kinds[4].push(json!({ "type": "unset", "id": id, "name": "padding" }));
                kinds[4].push(
                    json!({ "type": "set", "id": id, "name": "background", "value": "canvas" }),
                );
            }
            _ => {}
        }
        if layer.name == "Text" {
            kinds[5].push(json!({ "type": "set", "id": id, "name": "content", "value": "A text that makes this line longer than it was before" }));
            kinds[5].push(json!({ "type": "remove", "id": id }));
        }
    }
    for (kind, commands) in kinds.into_iter().enumerate() {
        assert!(commands.len() > 8, "{kind}");
        let commands: Vec<Command> = (commands.into_iter())
            .map(|c| serde_json::from_value(c).expect("a command"))
            .collect();
        let (all, nodes) = apply_batch(&source, &commands).expect("it applies");
        let (each, places) = one_by_one(&source, &commands);
        assert_eq!(all, each, "{kind}");
        assert_eq!(
            nodes.into_iter().map(|n| n.to).collect::<Vec<_>>(),
            places,
            "{kind}"
        );
    }
}
