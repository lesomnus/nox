//! Times the engine on large generated screens. Prints the numbers with `cargo test --release
//! --test bench -- --nocapture`. The limits only catch an accidental return to quadratic work.

use std::time::{Duration, Instant};

use nox_studio_engine::{Command, apply_batch, inspect, preview};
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
