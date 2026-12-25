import { describe, it, expect } from "vitest";
import { inspect, revision } from "./tsx";
import { ScreenDocument, Conflict } from "./document";

const screen = (
  attrs: string,
) => `import { Stack as Row, Text } from "@lesomnus/nox";
export function Card(){return <Row${attrs}><Text>{user.name}</Text></Row>}`;
describe("TSX editing", () => {
  it("updates only the literal, preserving expressions, comments and aliases", () => {
    const code = screen(" gap={/* next */ 8} onClick={save}");
    const file = inspect(code);
    expect(file.model.layers.map((l) => [l.name, l.depth])).toEqual([
      ["Stack", 0],
      ["Text", 1],
    ]);
    expect(file.edit("n0", "gap", 8)).toBe(code);
    expect(file.edit("n0", "gap", 12)).toBe(code.replace("8}", "12}"));
    expect(file.preview()).toContain('data-nox-node="n1"');
  });
  it("handles omitted, shorthand, quoted and expression attributes", () => {
    expect(inspect(screen("")).edit("n0", "gap", 8)).toBe(screen(" gap={8}"));
    expect(inspect(screen(" wrap")).edit("n0", "wrap", false)).toBe(
      screen(" wrap={false}"),
    );
    expect(inspect(screen(" gap='sm'")).edit("n0", "gap", "md")).toBe(
      screen(" gap='md'"),
    );
    expect(inspect(screen(' gap="md"')).edit("n0", "gap", 16)).toBe(
      screen(" gap={16}"),
    );
    expect(inspect(screen(" gap={8}")).edit("n0", "gap", "sm")).toBe(
      screen(' gap="sm"'),
    );
  });
  it("rejects unknown properties, unsafe or ambiguous edits", () => {
    for (const attrs of [
      " gap={config.gap}",
      " {...props}",
      " gap={n+1}",
      " gap={8} gap={9}",
    ]) {
      expect(() => inspect(screen(attrs)).edit("n0", "gap", 10)).toThrow();
    }
    expect(() => inspect(screen("")).edit("n0", "onClick", "go")).toThrow();
    expect(() => inspect(screen("")).edit("n0", "gap", -2)).toThrow();
    expect(() => inspect(screen("")).edit("n0", "gap", "bogus")).toThrow();
    expect(() => inspect(screen("")).edit("n0", "wrap", "false")).toThrow();
    const repeated = screen("").replace(
      "{user.name}",
      "{items.map(item=><Row gap={1}/>)}",
    );
    expect(() => inspect(repeated).edit("n2", "gap", 10)).toThrow();
  });
  it("does not apply an old undo over an external edit", () => {
    let text = screen("");
    const doc = new ScreenDocument(
      () => text,
      (v) => {
        text = v;
      },
    );
    const first = doc.commit({
      type: "set",
      id: "n0",
      name: "gap",
      value: 16,
      revision: revision(text),
    });
    text = screen(" gap={8}");
    expect(() =>
      doc.commit({ type: "undo", revision: first.revision }),
    ).toThrow(Conflict);
    expect(() =>
      doc.commit({ type: "undo", revision: revision(text) }),
    ).toThrow();
    expect(text).toBe(screen(" gap={8}"));
  });
});

describe("structure", () => {
  it("inserts imported aliases and preserves non-Nox children", () => {
    const input = screen("");
    expect(inspect(input).insert("n0", "Stack")).toBe(
      input.replace("</Row>", "<Row gap={8}></Row></Row>"),
    );
    const output = inspect(input).insert("n0", "Divider");
    expect(output).toContain(
      'import { Stack as Row, Text, Divider } from "@lesomnus/nox";',
    );
    expect(output).toContain("<Text>{user.name}</Text><Divider />");
    expect(() => inspect(input).insert("n0", "script")).toThrow();
  });
  it("reorders complete sibling subtrees without reprinting them", () => {
    const code = screen("").replace(
      "</Row>",
      "<Row gap={1}><Text>A</Text></Row></Row>",
    );
    expect(inspect(code).move("n1", "n2")).toContain(
      "<Row><Row gap={1}><Text>A</Text></Row><Text>{user.name}</Text></Row>",
    );
    expect(() => inspect(code).move("n1", "n3")).toThrow();
    expect(() =>
      inspect(code.replace("</Text><Row", "</Text>{/* comment */}<Row")).move(
        "n1",
        "n2",
      ),
    ).toThrow();
  });
  it("keeps text as literal data", () => {
    const code = screen("").replace("{user.name}", "Title");
    const text = '</Text>"{oops()}';
    const next = inspect(code).edit("n1", "content", text);
    expect(inspect(next).model.layers[1].fields[0].value).toBe(text);
    expect(() => inspect(screen("")).edit("n1", "content", text)).toThrow();
  });
});

it("escapes free-form attributes in a quoted expression", () => {
  const source = `import { Image } from "@lesomnus/nox"; export default () => <Image alt={'old'}/>`;
  const alt = "Lin's photo";
  const updated = inspect(source).edit("n0", "alt", alt);
  expect(updated).toContain("alt={" + JSON.stringify(alt) + "}");
});

const nox = (names: string, body: string) =>
  `import { ${names} } from "@lesomnus/nox";\nexport default () => ${body};\n`;
const locks = (code: string) =>
  inspect(code).model.layers.map((l) => l.fields[0]?.locked);

describe("literal text", () => {
  const code = nox("Text", "<Text>@linpark</Text>");
  it("stays plain when JSX can hold it", () => {
    expect(inspect(code).edit("n0", "content", "@lin")).toBe(
      code.replace("@linpark", "@lin"),
    );
    expect(inspect(code).edit("n0", "content", "안녕 👋")).toBe(
      code.replace("@linpark", "안녕 👋"),
    );
  });
  it.each(["", " a", "a ", "{", "}", "<", ">", "&", "a\nb", "a\rb"])(
    "is quoted as an expression for %j",
    (value) => {
      const next = inspect(code).edit("n0", "content", value);
      expect(next).toBe(code.replace("@linpark", `{${JSON.stringify(value)}}`));
      expect(inspect(next).model.layers[0].fields[0].value).toBe(value);
    },
  );
});

describe("shared components", () => {
  const row = "const Row = () => <Stack gap={1}><Text>A</Text></Stack>;\n";
  it.each([
    ["rendered twice", "<><Row /><Row /></>"],
    ["rendered in a call", "<>{items.map((i) => <Row key={i} />)}</>"],
    ["passed to a call", "<>{items.map(Row)}</>"],
  ])("locks a component %s", (_, body) => {
    const code = row + nox("Stack, Text", body);
    const file = inspect(code);
    expect(locks(code)).toEqual(["Shared component", "Shared component"]);
    expect(file.model.layers[0].container).toBe(false);
    expect(file.model.layers[1].fields.map((f) => f.name)).not.toContain(
      "content",
    );
    expect(() => file.edit("n0", "gap", 2)).toThrow();
    expect(() => file.insert("n0", "Text")).toThrow();
  });
  it("locks components used by a shared component", () => {
    const code =
      row +
      "const List = () => <Row />;\n" +
      nox("Stack, Text", "<><List /><List /></>");
    expect(locks(code)).toEqual(["Shared component", "Shared component"]);
  });
  it("keeps a component with one instance editable", () => {
    const code = row + nox("Stack, Text", "<Row />");
    expect(inspect(code).edit("n0", "gap", 2)).toBe(
      code.replace("gap={1}", "gap={2}"),
    );
  });
});

it("annotates after type arguments", () => {
  const code = nox("Grid", "<Grid<number> columns={2} />");
  expect(inspect(code).preview()).toContain(
    '<Grid<number> data-nox-node="n0" columns={2} />',
  );
});

it("writes a token without an expression and keeps the quote style", () => {
  const code = (gap: string) => nox("Stack", `<Stack gap=${gap} />`);
  const edit = (gap: string) => inspect(code(gap)).edit("n0", "gap", "md");
  expect(edit("{8}")).toBe(code('"md"'));
  expect(edit("'sm'")).toBe(code("'md'"));
  expect(edit('"sm"')).toBe(code('"md"'));
  expect(edit("{/* next */ 8}")).toBe(code('{/* next */ "md"}'));
});

describe("imports", () => {
  it("adds one name per line to a multi-line import", () => {
    const code = `import {\n  Stack,\n  Text,\n} from "@lesomnus/nox";\nexport default () => <Stack></Stack>;`;
    expect(inspect(code).insert("n0", "Divider")).toBe(
      code
        .replace("  Text,\n", "  Text,\n  Divider,\n")
        .replace("</Stack>", "<Divider /></Stack>"),
    );
  });
  it("ignores the name in comments and strings but not real bindings", () => {
    const code =
      nox("Stack", '<Stack id="Divider"></Stack>') + "// Divider goes here\n";
    expect(inspect(code).insert("n0", "Divider")).toContain(
      "import { Stack, Divider } from",
    );
    expect(() =>
      inspect(code + "const Divider = 1;").insert("n0", "Divider"),
    ).toThrow();
  });
  it("reads and inserts through a namespace", () => {
    const code = `import * as N from "@lesomnus/nox";\nexport default () => <N.Stack gap={8}></N.Stack>;`;
    expect(inspect(code).edit("n0", "gap", 9)).toBe(code.replace("8", "9"));
    expect(inspect(code).insert("n0", "Divider")).toBe(
      code.replace("</N.Stack>", "<N.Divider /></N.Stack>"),
    );
  });
});

describe("source preservation", () => {
  const code = `// 🎨 한글\r\nimport { Stack, Text } from "@lesomnus/nox";\r\nexport default () => (\r\n  <Stack /* 간격 📏 */ gap={/* px */ 8}>\r\n    <Text>안녕 👋</Text>\r\n    <Text>둘</Text>\r\n  </Stack>\r\n);\r\n`;
  it("uses the right positions after Korean, emoji and comments", () => {
    const file = inspect(code);
    expect(file.model.layers.map((l) => l.line)).toEqual([4, 5, 6]);
    expect(file.edit("n0", "gap", 9)).toBe(code.replace("*/ 8", "*/ 9"));
    expect(file.edit("n1", "content", "네 🙆")).toBe(
      code.replace("안녕 👋", "네 🙆"),
    );
    expect(file.move("n1", "n2")).toBe(
      code.replace("안녕 👋", "#").replace("둘", "안녕 👋").replace("#", "둘"),
    );
  });
  it("adds lines with CRLF", () => {
    const next = inspect(code).insert("n0", "Divider");
    expect(next).toContain("    <Divider />\r\n  </Stack>");
    expect(next.replaceAll("\r\n", "")).not.toContain("\n");
  });
  it("returns the identical source for a no-op", () => {
    expect(inspect(code).edit("n0", "gap", 8)).toBe(code);
    expect(inspect(code).edit("n1", "content", "안녕 👋")).toBe(code);
    expect(inspect(code).move("n1", "n1")).toBe(code);
  });
  it("never writes preview annotations to disk", () => {
    let disk = code;
    const doc = new ScreenDocument(
      () => {
        inspect(disk).preview();
        return disk;
      },
      (text) => (disk = text),
    );
    for (const command of [
      { type: "set", id: "n0", name: "gap", value: "md" },
      { type: "insert", id: "n0", name: "Divider" },
      { type: "move", id: "n1", to: "n2" },
      { type: "undo" },
      { type: "redo" },
    ] as const) {
      doc.commit({ ...command, revision: revision(disk) });
      expect(disk).not.toMatch(/data-nox-node|__nox/);
    }
  });
  it("refuses to edit a file it cannot parse", () => {
    const file = inspect(code.replace("</Stack>", ""));
    expect(file.model.layers).toEqual([]);
    expect(() => file.edit("n0", "gap", 9)).toThrow("syntax");
  });
});
