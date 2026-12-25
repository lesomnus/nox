import { format } from "prettier";
import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { applyCommand } from "../source/commands";
import { lintSource } from "../state/lint";
import { rootsOf } from "../state/snippet";
import { expand } from "../../../../tooling/catalog";
import { componentIn, sourceOf, templates } from "./templates";

describe.each(templates)("the $id template", ({ id, jsx }) => {
  it("is a screen without issues", () => {
    const source = sourceOf(jsx, "Start");
    const { wire } = inspect(source);
    expect(wire.layers.length).toBeGreaterThan(0);
    const { layers } = expand(wire, source);
    expect(layers.filter((l) => l.local || l.external)).toEqual([]);
    const issues = lintSource(source, layers);
    if (id !== "blank") expect(issues).toEqual([]);
  });
  it("can be pasted into an empty screen", () => {
    expect(rootsOf(jsx)).toHaveLength(1);
    const empty = "export default function A() {\n  return null;\n}\n";
    const pasted = applyCommand(empty, {
      type: "paste",
      id: "root",
      source: jsx,
    });
    expect(inspect(pasted).wire.empty).toBeUndefined();
  });
});

it("writes a file the way the project does", () => {
  const like = "import { a } from 'b'\nif (a) {\n\tb()\n}\n";
  expect(sourceOf("<Stack>\n  <Text>A</Text>\n</Stack>", "A", like)).toBe(
    "import { Stack, Text } from '@lesomnus/nox'\n\nexport default function A() {\n\treturn (\n\t\t<Stack>\n\t\t\t<Text>A</Text>\n\t\t</Stack>\n\t)\n}\n",
  );
});

it("needs little work by a formatter", async () => {
  const { jsx } = templates[0];
  const source = sourceOf(jsx, "Start");
  expect(await format(source, { parser: "typescript" })).toBe(source);
});

it("names the component after the file", () => {
  expect(componentIn("order-list.tsx")).toBe("OrderList");
  expect(componentIn("orderList")).toBe("OrderList");
  expect(componentIn("404.tsx")).toBe("Screen404");
});
