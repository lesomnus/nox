import { format } from "prettier";
import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { applyCommand } from "../source/commands";
import { lintSource } from "../state/lint";
import { rootsOf } from "../state/snippet";
import { readModel } from "../state/html";
import { componentIn, sourceOf, templates } from "./templates";

describe.each(templates)("the $id template", ({ id, jsx }) => {
  it("is a screen without issues", () => {
    const source = sourceOf(jsx, "Start");
    const { wire } = inspect(source);
    expect(wire.layers.length).toBeGreaterThan(0);
    const { layers } = readModel(wire, source);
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

describe.each(templates)("the file of the $id template", ({ jsx }) => {
  it.each([
    ["the settings of Prettier", "", {}],
    [
      "tabs, single quotes and no semicolons",
      "import { a } from 'b'\nif (a) {\n\tb()\n}\n",
      { useTabs: true, singleQuote: true, semi: false },
    ],
    [
      "four spaces",
      'import { a } from "b";\nif (a) {\n    b();\n}\n',
      { tabWidth: 4 },
    ],
  ])("is what Prettier writes with %s", async (_, like, options) => {
    const source = sourceOf(jsx, "Start", like);
    expect(await format(source, { parser: "typescript", ...options })).toBe(
      source,
    );
  });
});

it("names the component after the file", () => {
  expect(componentIn("order-list.tsx")).toBe("OrderList");
  expect(componentIn("orderList")).toBe("OrderList");
  expect(componentIn("404.tsx")).toBe("Screen404");
});
