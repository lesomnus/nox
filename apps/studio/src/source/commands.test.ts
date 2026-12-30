import { describe, expect, it } from "vitest";
import { applyBatch, applyCommand } from "./commands";

const nox = (body: string) =>
  `import { Stack, Text } from "@lesomnus/nox";\nexport default () => ${body};\n`;

describe("batches", () => {
  const code = nox("<Stack><Text>A</Text><Text>B</Text></Stack>");
  it("keeps following a node after it moves", () => {
    const { source, nodes } = applyBatch(code, [
      { type: "move", id: "n1", to: "n2" },
      { type: "set", id: "n1", name: "content", value: "first" },
    ]);
    expect(source).toBe(nox("<Stack><Text>B</Text><Text>first</Text></Stack>"));
    expect(nodes).toEqual([
      { from: "n0", to: "n0" },
      { from: "n1", to: "n2" },
      { from: "n2", to: "n1" },
    ]);
  });
  it("rejects IDs that were not in the original source", () => {
    expect(() =>
      applyBatch(code, [
        { type: "insert", id: "n0", name: "Text" },
        { type: "set", id: "n3", name: "content", value: "new" },
      ]),
    ).toThrow();
  });
  it("applies one command", () => {
    expect(applyCommand(code, { type: "insert", id: "n0", name: "Text" })).toBe(
      `import { Stack, Text } from "@lesomnus/nox";
export default () => (
  <Stack>
    <Text>A</Text>
    <Text>B</Text>
    <Text>Text</Text>
  </Stack>
);
`,
    );
  });
});
