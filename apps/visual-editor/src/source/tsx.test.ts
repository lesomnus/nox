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
      screen(' gap={"sm"}'),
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
    expect(output).toContain('import { Divider } from "@lesomnus/nox";');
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
