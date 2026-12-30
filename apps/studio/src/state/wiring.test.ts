import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import { lintSource } from "./lint";
import {
  addState,
  clickName,
  clicksOf,
  freeName,
  hrefProblem,
  idleHandlers,
  interactionOf,
  isAddress,
  isIdle,
  navigate,
  needsState,
  ownStates,
  renamesFor,
  separate,
  sharesWith,
  statesFor,
  targetsOf,
  twinsOf,
  wiredTo,
} from "./wiring";

const { sources } = JSON.parse(
  readFileSync("apps/studio/fixtures/engine/code/cases.json", "utf8"),
) as { sources: Record<string, string> };
const read = (source: string) => {
  const { layers } = readModel(inspect(source).wire, source);
  const named = (name: string, nth = 0) =>
    layers.filter((l) => l.name === name)[nth];
  return { source, layers, named };
};
const controls = read(sources.controls);
const connected = read(sources.connected);
const flags = [
  { name: "on", setter: "setOn" },
  { name: "open", setter: "setOpen" },
];

describe("connecting controls", () => {
  it("tells handlers that do nothing", () => {
    for (const code of [undefined, "() => {}", "(_) => { }", "undefined"])
      expect(isIdle(code)).toBe(true);
    for (const code of ["save", "() => save()", "() => { save(); }"])
      expect(isIdle(code)).toBe(false);
    expect(idleHandlers(controls.named("Switch"))).toEqual(["onChange"]);
    expect(idleHandlers(controls.named("Button"))).toEqual([]);
  });

  it("offers a state to what has none", () => {
    expect(needsState(controls.named("Switch"))).toBe(true);
    expect(needsState(controls.named("Dialog"))).toBe(true);
    expect(needsState(controls.named("Button"))).toBe(false);
    expect(needsState(connected.named("Switch"))).toBe(false);
    expect(needsState(connected.named("Dialog"))).toBe(false);
    const { lines, commands } = addState(
      controls.named("Switch"),
      controls.source,
    );
    expect(lines).toEqual([
      "const [digest, setDigest] = useState(false);",
      "<Switch checked={digest} onChange={setDigest}>",
    ]);
    expect(commands).toMatchObject([
      { type: "connect_state", id: "n1", name: "digest", init: "false" },
    ]);
  });

  it("takes the text of a comment out of the event", () => {
    const { named, source, layers } = read(sources.composer);
    const composer = named("CommentComposer");
    expect(needsState(composer)).toBe(true);
    const { lines, commands } = addState(composer, source);
    // Its label says what to do, which is no name.
    expect(lines).toEqual([
      'const [draft, setDraft] = useState("");',
      "<CommentComposer value={draft} onChange={(event) => setDraft(event.currentTarget.value)}>",
    ]);
    expect(commands).toMatchObject([
      { name: "draft", event: "onChange", reads: "currentTarget.value" },
    ]);
    const wired = read(
      source
        .replace(
          "  return",
          '  const [draft, setDraft] = useState("");\n  return',
        )
        .replace('value=""', "value={draft}")
        .replace("() => {}", "(event) => setDraft(event.currentTarget.value)"),
    );
    const now = wired.named("CommentComposer");
    expect(wiredTo(now, wired.source)).toEqual({ name: "draft", init: '""' });
    const label = { id: now.id, name: "label", value: "Answer" } as const;
    expect(
      renamesFor([{ type: "set", ...label }], wired.layers, wired.source),
    ).toEqual([]);
    expect(layers).toHaveLength(2);
  });

  it("names a state after the label", () => {
    expect(freeName("Weekly digest", "enabled", "")).toBe("weeklyDigest");
    expect(freeName("알림", "enabled", "")).toBe("enabled");
    expect(freeName("Default", "enabled", "")).toBe("enabled");
    expect(freeName("Open", "x", "<Dialog open={false} />")).toBe("open");
    expect(freeName("Open", "x", "const open = 1;")).toBe("open2");
    expect(freeName("Open", "x", "setOpen(true)")).toBe("open2");
  });

  it("reads what a button does", () => {
    const { layers, named } = connected;
    const read = (nth: number) =>
      interactionOf(named("Button", nth), layers, flags);
    expect(read(0)).toEqual({ kind: "open", layer: named("Dialog") });
    expect(read(1)).toEqual({ kind: "custom", code: "save" });
    expect(read(2)).toEqual({ kind: "none" });
  });

  it("offers what a button could do", () => {
    const { layers, named, source } = controls;
    const targets = targetsOf(named("Button"), layers, [], source);
    expect(targets.map((t) => t.label)).toEqual([
      "Open Dialog “Hi”",
      "Toggle Switch “Digest”",
    ]);
    expect(targets[0].wiring!.commands).toEqual([
      {
        type: "connect_state",
        id: "n3",
        name: "dialogOpen",
        init: "false",
        value: "open",
        event: "onClose",
        sets: "false",
      },
      {
        type: "connect_event",
        id: "n2",
        event: "onClick",
        state: "dialogOpen",
        to: "on",
      },
    ]);
    const more = targetsOf(
      connected.named("Button"),
      connected.layers,
      flags,
      connected.source,
    );
    expect(more.map((t) => t.label)).toEqual([
      "Open Dialog",
      "Toggle on",
      "Toggle open",
    ]);
  });

  it("knows which elements have a click", () => {
    const { named, layers, source } = read(sources.elements);
    const [button, link] = [named("button"), named("a")];
    expect(clicksOf(button)).toEqual(["onClick"]);
    expect(clicksOf(link)).toEqual(["onClick"]);
    expect(clicksOf(named("main"))).toEqual([]);
    expect(clicksOf(named("Card"))).toEqual([]);
    const card = {
      ...named("Card"),
      project: "/card#Card",
      fields: [
        { name: "onClick", kind: "function" },
        { name: "onRetryPress", kind: "function" },
        { name: "onButtonClick", kind: "function", returns: true },
        { name: "onChange", kind: "function" },
        { name: "onClicked", kind: "function" },
        { name: "onPress", kind: "text" },
      ] as never,
    };
    expect(clicksOf(card)).toEqual(["onClick", "onRetryPress"]);
    expect(clickName("onRetryPress")).toBe("on retry press");
    const open = [{ name: "open", setter: "setOpen" }];
    expect(interactionOf(link, layers, open)).toEqual({
      kind: "toggle",
      state: "open",
    });
    expect(interactionOf(card, layers, open, "onRetryPress")).toEqual({
      kind: "none",
    });
    const [toggle] = targetsOf(card, layers, open, source, "onRetryPress");
    expect(toggle.wiring).toMatchObject({
      summary: "Toggle open on retry press",
      lines: ["<Card onRetryPress={() => setOpen((value) => !value)}>"],
      commands: [{ type: "connect_event", event: "onRetryPress" }],
    });
  });

  it("reads a call that is too long for one line", () => {
    const { layers, named } = controls;
    const button = named("Button");
    const doing = (code: string) =>
      interactionOf(
        { ...button, opening: `<Button onClick={${code}}>` },
        layers,
        [{ name: "on", setter: "setOn" }] as never,
      );
    for (const [open, close] of [
      ["", ""],
      ["\n  ", ",\n"],
    ]) {
      const call = (name: string, arg: string) =>
        doing(`() =>${open || " "}${name}(${open}${arg}${close})`);
      expect(call("window.location.assign", `"/it's"`)).toEqual({
        kind: "navigate",
        href: "/it's",
      });
      expect(call("window.location.assign", `'/?a="1"\\'\\\\'`)).toEqual({
        kind: "navigate",
        href: `/?a="1"'\\`,
      });
      for (const flip of ["(value) => !value", "value => !value"])
        expect(call("setOn", flip)).toEqual({ kind: "toggle", state: "on" });
    }
    expect(doing(`() => window.location.assign("/" + "a")`).kind).toBe(
      "custom",
    );
  });

  it("checks an address", () => {
    for (const good of ["/a", "?q=1", "https://a.b/c:d", "mailto:a@b.c"])
      expect(hrefProblem(good), good).toBeUndefined();
    for (const bad of ["", "/a b", "javascript:alert(1)", "data:text/html,a"])
      expect(hrefProblem(bad), bad).toBeTruthy();
    expect(navigate(controls.named("Button"), "/a").lines).toEqual([
      `<Button onClick={() => window.location.assign("/a")}>`,
    ]);
    expect(navigate(controls.named("Button"), `/?a="1"`).lines).toEqual([
      `<Button onClick={() => window.location.assign('/?a="1"')}>`,
    ]);
  });
});

describe("issues with a fix", () => {
  const issues = (body: string, names: string) => {
    const { source, layers } = read(
      `import { ${names} } from "@lesomnus/nox";\nexport default function A() {\n  return ${body};\n}\n`,
    );
    return lintSource(source, layers).map(({ message, fix }) => [
      message,
      fix?.commands[0],
    ]);
  };
  it("finds controls that do nothing", () => {
    expect(
      issues(
        '<Switch label="A" checked={false} onChange={() => {}} />',
        "Switch",
      ),
    ).toMatchObject([
      ["onChange of Switch does nothing.", { type: "connect_state" }],
    ]);
    expect(issues("<Button onClick={() => {}}>A</Button>", "Button")).toEqual([
      ["onClick of Button does nothing.", undefined],
    ]);
  });
  it("finds inputs that are called something else than their label", () => {
    const field = (name: string) =>
      issues(
        `<FormField label="Email"><input ${name} /></FormField>`,
        "FormField",
      );
    expect(field('aria-label="Label"')).toEqual([
      [
        "The field “Email” is announced as “Label”.",
        {
          type: "remove_attribute",
          id: "h0",
          name: "aria-label",
        },
      ],
    ]);
    expect(field('aria-label="Email"')).toEqual([]);
    expect(field("aria-label={name}")).toEqual([]);
    expect(field("onInput={(e) => a > 1}")).toEqual([]);
  });
  it("finds a page without a main heading", () => {
    expect(issues('<Text variant="title">A</Text>', "Text")).toEqual([
      [
        "This page has no main heading (h1). Its title could be one.",
        { type: "set", id: "n0", name: "as", value: "h1" },
      ],
    ]);
    expect(issues('<Text variant="title" as="h1">A</Text>', "Text")).toEqual(
      [],
    );
    expect(issues("<Text>A</Text>", "Text")).toEqual([]);
  });
  it("removes an import that nothing uses, by any name", () => {
    expect(issues("<Text>A</Text>", "Text, Box as Card")).toEqual([
      [
        "Card is imported but not used.",
        {
          type: "remove_import",
          module: "@lesomnus/nox",
          name: "Box",
          alias: "Card",
        },
      ],
    ]);
  });
});

describe("states of several controls", () => {
  const page = (body: string) =>
    read(`import { useState } from "react";
import { Button, Dialog, Stack, Switch } from "@lesomnus/nox";

export function Page() {
  const [setting, setSetting] = useState(true);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [rows, setRows] = useState(load());
  return (
    <Stack>
      ${body}
    </Stack>
  );
}
`);
  const wired =
    '<Switch label="Setting" checked={setting} onChange={setSetting} />';
  const { layers, source, named } = page(`${wired}
      ${wired.replace("Setting", "Dark mode")}
      <Stack>
        <Button onClick={() => setDialogOpen(true)}>Open</Button>
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)}>
          <Button onClick={() => setDialogOpen(false)}>Close</Button>
        </Dialog>
      </Stack>
      <Switch label="Rows" checked={rows} onChange={setRows} />
      <Switch label="Own" checked={setting} onChange={(on) => save(on)} />
      <Switch label="Fixed" checked={false} onChange={() => {}} />`);

  it("knows the one of a control", () => {
    expect(wiredTo(named("Switch"), source)).toEqual({
      name: "setting",
      init: "true",
    });
    expect(wiredTo(named("Dialog"), source)).toEqual({
      name: "dialogOpen",
      init: "false",
    });
    // What it begins with, or what the handler does, is up to the app.
    for (const nth of [2, 3, 4])
      expect(wiredTo(named("Switch", nth), source)).toBeUndefined();
  });
  it("gives a copy its own, together with the buttons in it", () => {
    const box = named("Stack", 1);
    const { names, commands } = ownStates(layers, [box.id], source);
    expect(names).toEqual(["dialogOpen2"]);
    expect(
      commands.map((c) => ("state" in c ? [c.state, c.to] : c)),
    ).toMatchObject([
      { type: "connect_state", name: "dialogOpen2", init: "false" },
      ["dialogOpen2", "on"],
      ["dialogOpen2", "off"],
    ]);
  });
  it("names it after the label, and only once per state", () => {
    const both = [named("Switch").id, named("Switch", 1).id];
    const { names, commands } = ownStates(layers, both, source);
    expect(names).toEqual(["setting2"]);
    expect(commands).toHaveLength(2);
    expect(commands[1]).not.toHaveProperty("init");
    expect(separate(named("Switch", 1), source)).toMatchObject({
      commands: [{ name: "darkMode", init: "true" }],
    });
    expect(ownStates(layers, [named("Switch", 4).id], source).commands).toEqual(
      [],
    );
  });
  it("leaves the elements of a list alone", () => {
    const list = page(`{[1, 2].map((n) => (
        <Stack key={n}>${wired}</Stack>
      ))}`);
    const { id } = list.named("Switch");
    expect(ownStates(list.layers, [id], list.source).commands).toEqual([]);
  });
  it("lists who shares it, and what else there is to share", () => {
    const [first, second] = [named("Switch"), named("Switch", 1)];
    expect(sharesWith(first, layers, source)).toEqual([second]);
    expect(statesFor(first, layers, source)).toMatchObject([
      { name: "setting" },
      { name: "dialogOpen", wiring: { commands: [{ name: "dialogOpen" }] } },
    ]);
  });
  it("renames it with the label if nobody else has it", () => {
    const label = (id: string, value: string) =>
      renamesFor([{ type: "set", id, name: "label", value }], layers, source);
    expect(label(named("Switch").id, "Sound")).toEqual([]);
    const one = page(wired);
    const set = (value: string) =>
      renamesFor(
        [{ type: "set", id: one.named("Switch").id, name: "label", value }],
        one.layers,
        one.source,
      );
    expect(set("Sound on")).toMatchObject([
      { type: "rename_state", value: "checked", name: "soundOn" },
    ]);
    // The case is the same name, and a name that somebody chose stays.
    expect(set("setting")).toEqual([]);
    const chosen = page(wired.replace("Setting", "Sound"));
    expect(
      renamesFor(
        [
          {
            type: "set",
            id: chosen.named("Switch").id,
            name: "label",
            value: "Music",
          },
        ],
        chosen.layers,
        chosen.source,
      ),
    ).toEqual([]);
  });
});

describe("a dialog that gets a state", () => {
  const dialog = read(`import { Button, Dialog } from "@lesomnus/nox";
export default () => (
  <Dialog open={false} onClose={() => {}}>
    <Button type="button">Close</Button>
    <Button type="button">Save</Button>
    <Button type="button" onClick={leave}>Cancel</Button>
  </Dialog>
);
`);
  it("can be closed with the button that says so", () => {
    const { commands, lines } = addState(
      dialog.named("Dialog"),
      dialog.source,
      dialog.layers,
    );
    expect(commands).toMatchObject([
      { type: "connect_state" },
      { type: "connect_event", id: dialog.named("Button").id, to: "off" },
    ]);
    expect(lines).toHaveLength(3);
  });
});

describe("a label that is shown and read out", () => {
  const { layers, named } = read(`import * as Nox from "@lesomnus/nox";
import { Section, SectionHeading, Stack, Switch, Text } from "@lesomnus/nox";
export default () => (
  <Section aria-label="Sound">
    <SectionHeading title="Sound" />
    <Stack>
      <Text>Music</Text>
      <Text>Other</Text>
      <Switch label="Music" checked={false} onChange={() => {}} />
    </Stack>
    <Text>Music</Text>
  </Section>
);
`);
  const set = (id: string, name: string, value: string) =>
    twinsOf([{ type: "set", id, name, value }], layers);
  it("changes in both places", () => {
    const [text, control] = [named("Text").id, named("Switch").id];
    expect(set(text, "content", "Loud")).toEqual([
      { type: "set", id: control, name: "label", value: "Loud" },
    ]);
    expect(set(control, "label", "Loud")).toEqual([
      { type: "set", id: text, name: "content", value: "Loud" },
    ]);
    const [section, heading] = [
      named("Section").id,
      named("SectionHeading").id,
    ];
    expect(set(heading, "title", "Loud")).toEqual([
      { type: "set", id: section, name: "aria-label", value: "Loud" },
    ]);
  });
  it("leaves what says something else, or is somewhere else", () => {
    expect(set(named("Text", 1).id, "content", "Loud")).toEqual([]);
    expect(set(named("Text", 2).id, "content", "Loud")).toEqual([]);
    expect(set(named("Text").id, "content", " ")).toEqual([]);
  });
});

it("knows which properties are an address", () => {
  const { layers } = read(`import { Link } from "react-router-dom";
import { ListItem } from "@lesomnus/nox";
import { Message, Tab } from "./own";
export default () => (
  <main>
    <link href="/a.css" />
    <a href="/a">A</a>
    <Link to="/b">B</Link>
    <ListItem title="C" />
    <Tab to="/d" />
    <Message to="Ada" />
  </main>
);
`);
  const found = layers.flatMap((layer) =>
    layer.fields.flatMap((f) =>
      isAddress(layer, f) ? `${layer.name} ${f.name} ${f.value ?? ""}` : [],
    ),
  );
  expect(found).toEqual([
    "a href /a",
    "Link to /b",
    "ListItem href ",
    "Tab to /d",
  ]);
});
