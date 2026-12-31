import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  componentNames,
  elementsIn,
  palette,
} from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { attributesOf, groupIssues, lintSource } from "./lint";
import { homeless, refusal } from "./nesting";

const lint = (source: string) =>
  lintSource(source, inspect(source).model.layers);
const nox = (body: string, names: string) =>
  `import { ${names} } from "@lesomnus/nox";\nexport default () => ${body};\n`;

describe("screen problems", () => {
  it("reads attribute names around strings, braces and comments", () => {
    const names = attributesOf(
      `<Button {...rest} a="x > {" b={{ c: "}" }} /* d */ e onClick={() => go(\`}\${f}\`)}>`,
    ).map((a) => a.name);
    expect(names.filter((n) => n !== "d")).toEqual(["a", "b", "e", "onClick"]);
  });
  it("finds missing labels, alternative text and handlers", () => {
    const body = `<Stack><Button><Icon name="add" /></Button><Image src="/a.png" /><Switch label="On" checked={on} /></Stack>`;
    expect(
      lint(nox(body, "Stack, Button, Icon, Image, Switch")).map(
        ({ layer, message }) => [layer, message],
      ),
    ).toEqual([
      ["n1", "An icon-only button needs an aria-label."],
      ["n3", "Image needs alt."],
      ["n4", "Connect onChange of Switch in the app."],
    ]);
  });
  it("counts text, expressions and slots as content", () => {
    const body = `<Section><SectionHeading title={<Text>{title}</Text>} actions={<Button><Icon name="add" />{label}</Button>} /><Table>{rows}</Table><Button>{label}</Button></Section>`;
    expect(
      lint(nox(body, "Section, SectionHeading, Text, Button, Icon, Table")),
    ).toEqual([]);
  });
  it("knows the main heading of a PageHeader", () => {
    const page = (header: string) =>
      lint(nox(`<DetailPage>${header}</DetailPage>`, "DetailPage, PageHeader"))
        .map((i) => i.message)
        .filter((m) => m.includes("main heading"));
    expect(page(`<PageHeader title="Laptop" />`)).toEqual([]);
    expect(page(`<PageHeader title="Laptop" titleAs="h1" />`)).toEqual([]);
    expect(page(`<PageHeader title="Laptop" titleAs="h2" />`)).toHaveLength(1);
  });
  it("leaves elements in a value of the app alone", () => {
    const body = `<ResourceTable label="Assets" rows={rows} getRowKey={key} columns={[{ id: "a", header: <Text>Name</Text>, cell: name }]} />`;
    const messages = lint(nox(body, "ResourceTable, Text")).map(
      (i) => i.message,
    );
    expect(messages.filter((m) => m.includes("slot"))).toEqual([]);
  });
  it("reports imports that lost their last use", () => {
    expect(lint(nox("<Stack />", "Stack, Text as T, type BoxProps"))).toEqual([
      expect.objectContaining({
        line: 1,
        message: "T is imported but not used.",
      }),
    ]);
  });
  const fixtures = "apps/studio/fixtures/";
  it.each(readdirSync(fixtures).filter((f) => f.endsWith(".tsx")))(
    "has nothing to say about %s",
    (file) => {
      const issues = lint(readFileSync(fixtures + file, "utf8"));
      // The products they come from have their main heading around them.
      const other = issues.filter((i) => !i.message.includes("(h1)"));
      expect(other).toEqual([]);
    },
  );
});

describe("nesting", () => {
  const { layers } = inspect(
    nox(
      `<Stack><Button>Go</Button><Section as="button"><Box></Box></Section>{list.map(() => <Box></Box>)}</Stack>`,
      "Stack, Button, Section, Box",
    ),
  ).model;
  it("explains why a layer refuses a component", () => {
    const why = (index: number, name: string) =>
      refusal(layers, layers[index], name);
    expect(why(0, "nox.preset.row")).toBeUndefined();
    expect(why(1, "Icon")).toBeUndefined();
    expect(why(1, "Stack")).toMatch(/can only hold/);
    expect(why(1, "Text")).toMatch(/single line of text/);
    expect(why(3, "Switch")).toMatch(/cannot be inside Section/);
    expect(why(4, "Text")).toMatch(/Code controls/);
    expect(homeless(layers, "LayerItem")).toMatch(/inside Layer/);
    expect(homeless(layers, "Text")).toBeUndefined();
  });
  it("checks what comes along with a layer that moves", () => {
    const { layers } = inspect(
      nox(
        `<div><a href="#"><div><i /></div></a><Stack><Text>One</Text></Stack><Stack><Button>Go</Button></Stack><p>Two</p></div>`,
        "Button, Stack, Text",
      ),
    ).model;
    const named = (name: string) => layers.filter((l) => l.name === name);
    const [, link] = named("div");
    const [plain, control] = named("Stack");
    expect(refusal(layers, link, plain)).toBeUndefined();
    expect(refusal(layers, link, control)).toMatch(
      /Button cannot be inside a\./,
    );
    expect(refusal(layers, layers[0], control)).toBeUndefined();
    expect(refusal(layers, link, "form")).toBeUndefined();
    expect(refusal(layers, link, "button")).toMatch(/another control/);
  });
});

describe("what a new component brings along", () => {
  const { layers } = inspect(
    nox(
      `<Stack><Form><FormField label="A"><input /></FormField></Form><button><b>Go</b></button></Stack>`,
      "Stack, Form, FormField",
    ),
  ).model;
  const named = (name: string) => layers.find((l) => l.name === name)!;
  const why = (parent: string, name: string) =>
    refusal(layers, named(parent), name);
  it("is checked as well", () => {
    expect(why("Form", "nox.preset.discussion")).toBe(
      "CommentComposer is a form, and a form cannot be inside another form.",
    );
    expect(why("Form", "nox.preset.discussion")).toBe(
      why("Form", "CommentComposer"),
    );
    expect(why("Stack", "nox.preset.discussion")).toBeUndefined();
    // A line of text on the screen has a reason of its own, which is no help.
    const form = inspect(nox("<Form><Text>A</Text></Form>", "Form, Text"));
    expect(homeless(form.model.layers, "nox.preset.discussion")).toMatch(
      /cannot be inside another form/,
    );
    expect(why("Form", "nox.preset.setting-row")).toBeUndefined();
    expect(why("Form", "nox.preset.text-field")).toBeUndefined();
  });
  it("is what a file gets", () => {
    for (const item of palette) {
      const { component, snippet, starter = "" } = item;
      const [open, close] = snippet(component).split(/(?=<\/\w+>$)/);
      const jsx = starter
        ? `${open.replace(/ \/>$/, ">")}${starter}${close ?? `</${component}>`}`
        : snippet(component);
      const { model } = inspect(
        `import { ${componentNames.join(", ")} } from "@lesomnus/nox";\nexport default () => (${jsx});`,
      );
      expect(elementsIn(jsx), item.id).toEqual(
        model.layers.map(({ name, depth }) => ({ name, depth })),
      );
    }
  });
});

describe("a state of several controls", () => {
  const source = `import { useState } from "react";
import { Dialog, Stack, Switch } from "@lesomnus/nox";
export default function Page() {
  const [on, setOn] = useState(false);
  return (
    <Stack>
      <Switch label="One" checked={on} onChange={setOn} />
      <Switch label="Two" checked={on} onChange={setOn} />
      <Dialog open={on} onClose={() => setOn(false)} />
    </Stack>
  );
}
`;
  const issues = (shared: string[] = []) =>
    lintSource(source, inspect(source).model.layers, shared).filter((i) =>
      i.message.includes("change together"),
    );
  it("is an issue unless it is on purpose", () => {
    // A dialog that a switch opens is no copy.
    expect(issues()).toHaveLength(1);
    expect(issues()[0].fix?.commands).toMatchObject([
      { type: "connect_state", name: "two", init: "false" },
    ]);
    expect(issues(["on"])).toEqual([]);
  });
});

it("puts the same issue of several places together", () => {
  const issues = [
    { line: 3, message: "onChange of Switch does nothing." },
    { line: 4, message: "An image has no alternative text." },
    { line: 9, message: "onChange of Switch does nothing." },
  ];
  expect(groupIssues(issues)).toEqual([
    { message: issues[0].message, issues: [issues[0], issues[2]] },
    { message: issues[1].message, issues: [issues[1]] },
  ]);
});
