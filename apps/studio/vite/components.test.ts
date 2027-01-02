import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { aliasesOf, keepFound, readFound } from "./components";
import { findComponents, Scanner } from "./scan";

// Reading the types of a project takes a few seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const root = mkdtempSync(join(tmpdir(), "nox-components-"));
const files = {
  "package.json": '{ "imports": { "#app/*": "./src/*" } }',
  "tsconfig.json":
    '{ "compilerOptions": { "strict": true, "jsx": "preserve", "module": "esnext", "moduleResolution": "bundler", "paths": { "@/*": ["./src/*"] } } }',
  // Stands in for the types of React.
  "src/react.ts": `export type Element = { type: string; props: object };
export type ReactNode = Element | string | number | boolean | null | undefined;
`,
  "src/ui/card.tsx": `import type { Element, ReactNode } from "../react";
export type Tone = "calm" | "loud";
type Leaf = { label: string; inner?: Leaf[] };
export function Card(props: {
  /** Shown in bold.
   * @default 'Card' */
  title: string; tone?: Tone; level?: number; open: boolean; icon?: ReactNode;
  onClose: () => void; save: () => Promise<void>; rows: string[];
  at: { x: number; name: string }; tree?: Leaf; since?: Date;
  /** @min 0
   * @max 5.5
   * @deprecated Use level. */
  stars?: number;
  size?: 1 | 2 | "auto"; footer?: Element; links?: { href: string; run: () => void }[];
  action?: { kind: "link"; href: string; note: string } | { kind: "close" | "back"; confirm?: boolean; note: number };
  state?: { ok: true; value: number } | { ok: false; error: string };
  plain?: { a: string } | { b: string };
  children?: ReactNode; "data-id"?: string;
}): Element { return props as never; }
export function helper(a: string) { return a; }
export const Context = { Provider: 1 };
`,
  "src/ui/offer.tsx": `export const Offer = memo(function Offer({
  off = true, look = "b", count = -2, note: text = "Hi", at = Date.now(), title, ...rest
}: {
  off?: boolean; look?: "a" | "b"; count?: number; at?: number;
  most?: number; mark?: string; loose?: string;
  /** @default "Old" */
  note?: string;
  /** @default "Said" */
  title?: string;
  open?: boolean; label?: string; at2?: number;
}): Element {
  const { most = LIMITS.most, mark = MARK, loose = LOOSE.mark } = rest;
  use(rest.open ?? true, rest.label || MARK, rest.at2 ?? Date.now());
  return null as never;
});
import type { Element } from "../react";
import { LIMITS, LOOSE, MARK } from "../limits";
declare function memo<T>(it: T): T;
declare function use(...all: unknown[]): void;
`,
  "src/limits.ts": `const LEAST = 4;
export const LIMITS = { least: LEAST, most: LEAST * 2 } as const;
export const MARK = "*" + "!";
export const LOOSE = { mark: "?" };
`,
  "src/ui/tag.tsx": `import type { Element } from "../react";
export default function Tag(props: { children: string }): Element { return props as never; }
export function Chart(props: { node: HTMLCanvasElement; symbol: symbol }): Element { return props as never; }
export function Spare(props: { size?: number }): Element { return props as never; }
export function Bars(props: {
  values: Record<string, number>;
  known?: Record<"a" | "b", number>;
  both?: { title: string; [name: string]: string };
  calls?: Record<string, () => void>;
  either?: { kind: "x"; [name: string]: string } | { kind: "y"; [name: string]: string };
}): Element { return props as never; }
`,
  "src/ui/cells/index.ts": 'export { default as Cell } from "./cell";\n',
  "src/ui/cells/cell.tsx": `import type { Element } from "../../react";
export default function Cell(props: { title?: string }): Element { return <td />; }
`,
  "src/ui/roots.tsx": `import type { Element, ReactNode } from "../react";
import { Cell } from "./cells";
declare const Fragment: (props: { children?: ReactNode }) => Element;
declare const memo: <P>(render: (props: P) => Element) => (props: P) => Element;
export function Row(props: { title: string }): Element { return (<tr><td>{props.title}</td></tr>) as never; }
export const Item = (props: { title?: string }): Element | null => props.title ? <li /> : null;
export const Press = memo((props: { title?: string }): Element => <button>{[1].map(() => { return <i /> })}</button>);
export function Either(props: { title?: string }): Element { if (props.title) return <p />; return <div />; }
export function Outer(props: { title?: string }): Element { return <Row title="One" />; }
export function Many(props: { title?: string }): Element { return <><li /><li /></>; }
export function Wrapped(props: { title?: string }): Element { return <>{/* note */}<li /></>; }
export function Shown(props: { title?: string }): Element { return <Fragment>{props.title && <><li /></>}</Fragment>; }
export function Spoken(props: { title?: string }): Element { return <>Text <li /></>; }
export function Blank(props: { title?: string }): Element { return <></>; }
export function Same(props: { title?: string }): Element | null {
  if (!props.title) return null;
  switch (props.title) { case "a": return <Item title="a" />; case "b": return <Wrapped />; }
  return <li />;
}
export function Differs(props: { title?: string }): Element { return props.title ? <Row title="One" /> : <Item />; }
export function Tree(props: { title?: string }): Element { return props.title ? <Tree /> : <ul><Tree /></ul>; }
export function Loop(props: { title?: string }): Element { return <Loop />; }
export function Far(props: { title?: string }): Element { return <Cell />; }
export const Renamed = memo(Cell);
export function Slot(props: { children?: ReactNode }): Element { return <>{props.children}</>; }
export function InSlot(props: { title?: string }): Element { return <Slot><li /></Slot>; }
export function Free(props: { as?: "li" | "a" }): Element { const Tag = props.as ?? "a"; return <Tag />; }
let Late = (props: { title?: string }): Element => <li />;
export function Changed(props: { title?: string }): Element { return <Late />; }
function Hidden(props: { title?: string }): Element { return <section />; }
export default Hidden;
`,
  "src/screens/roots.tsx":
    'import Hidden, { Row, Item, Press, Either, Outer, Many, Wrapped, Shown, Spoken, Blank, Same, Differs, Tree, Loop, Far, Renamed, Slot, InSlot, Free, Changed } from "../ui/roots";\n',
  "src/ui/index.ts": 'export * from "./card";\n',
  "src/screens/home.tsx": `import type { Element } from "../react";
import { Card, helper, Context } from "@/ui";
import Label, { Chart } from "../ui/tag";
export default function Home(props: { user: { name: string }; note?: string }): Element { return props as never; }
`,
  "src/screens/bars.tsx": 'import { Bars } from "../ui/tag";\n',
  "src/screens/offer.tsx": 'import { Offer } from "../ui/offer";\n',
  "src/screens/other.tsx": 'import { Card } from "../ui/card";\n',
};
beforeAll(() => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
const screens = ["src/screens/home.tsx", "src/screens/other.tsx"];

it("tells from the source what a component renders around everything else", async () => {
  const { project } = await findComponents({
    root,
    screens: ["src/screens/roots.tsx"],
  });
  const roots = project.components.map((c) => [c.name, c.root]);
  expect(Object.fromEntries(roots)).toEqual({
    Hidden: "section",
    Row: "tr",
    Item: "li",
    Press: "button",
    Either: undefined,
    Outer: "tr",
    Many: undefined,
    Wrapped: "li",
    Shown: "li",
    Spoken: undefined,
    Blank: undefined,
    Same: "li",
    Differs: undefined,
    Tree: "ul",
    Loop: undefined,
    // From another file, through an index.
    Far: "td",
    Renamed: "td",
    Slot: undefined,
    InSlot: undefined,
    Free: undefined,
    Changed: undefined,
  });
});
it("knows an object that takes any names", async () => {
  const { project } = await findComponents({
    root,
    screens: ["src/screens/bars.tsx"],
  });
  const number = { kind: "number", signed: true };
  expect(project.components[0].fields).toEqual([
    {
      name: "values",
      kind: "object",
      fields: {},
      rest: number,
      required: true,
    },
    {
      name: "known",
      kind: "object",
      fields: {
        a: { ...number, required: true },
        b: { ...number, required: true },
      },
    },
    {
      name: "both",
      kind: "object",
      fields: { title: { kind: "text", required: true } },
      rest: { kind: "text" },
    },
  ]);
  expect(project.components[0].template).toBe("<{tag} values={{}} />");
});
it("tells from the code what a component gives its props", async () => {
  const { project } = await findComponents({
    root,
    screens: ["src/screens/offer.tsx"],
  });
  const [{ fields }] = project.components;
  expect(fields.map((f) => [f.name, f.coded ?? f.default])).toEqual([
    ["off", true],
    ["look", "b"],
    ["count", -2],
    ["at", true],
    ["most", 8],
    ["mark", "*!"],
    ["loose", true],
    ["note", "Hi"],
    ["title", "Said"],
    ["open", true],
    ["label", "*!"],
    ["at2", true],
  ]);
});

it("tells from the types what the components of the app take", async () => {
  const { project, notices } = await findComponents({ root, screens });
  expect(notices).toEqual([]);
  expect(project.aliases).toEqual([
    ["#app/", "/src/"],
    ["@/", "/src/"],
  ]);
  const [card, tag, chart] = project.components;
  expect(project.components).toHaveLength(3);
  // The one import is through a barrel, and the other one is not.
  expect(card).toMatchObject({
    id: "/src/ui#Card",
    modules: ["/src/ui", "/src/ui/card"],
    from: "/src/ui",
    container: true,
    text: true,
    label: "Card",
    group: "This project",
  });
  expect(card.fields).toEqual([
    {
      name: "title",
      kind: "text",
      required: true,
      description: "Shown in bold.",
      default: "Card",
    },
    { name: "tone", kind: "choice", options: ["calm", "loud"] },
    { name: "level", kind: "number", signed: true },
    { name: "open", kind: "boolean", required: true },
    { name: "icon", kind: "text", slot: true },
    {
      name: "onClose",
      kind: "function",
      signature: "() => void",
      required: true,
    },
    {
      name: "save",
      kind: "function",
      returns: true,
      signature: "() => Promise<void>",
      required: true,
    },
    { name: "rows", kind: "list", item: { kind: "text" }, required: true },
    {
      name: "at",
      kind: "object",
      required: true,
      fields: {
        x: { kind: "number", signed: true, required: true },
        name: { kind: "text", required: true },
      },
    },
    {
      name: "tree",
      kind: "object",
      // It holds itself, so there is an end to what is described.
      fields: { label: { kind: "text", required: true } },
    },
    {
      name: "stars",
      kind: "number",
      signed: true,
      limits: { min: 0, max: 5.5 },
      deprecated: "Use level.",
    },
    {
      name: "size",
      kind: "number",
      signed: true,
      keywords: ["auto"],
      allowed: [1, 2],
    },
    { name: "footer", kind: "slot" },
    {
      name: "links",
      kind: "list",
      item: {
        kind: "object",
        // An editor cannot make up what `run` does.
        partial: true,
        fields: {
          href: { kind: "text", required: true },
          run: { kind: "function", signature: "() => void", required: true },
        },
      },
    },
    {
      name: "action",
      kind: "object",
      // Only the variants know that `note` is a text in one of them and a number in the others.
      fields: {
        kind: {
          kind: "choice",
          options: ["link", "close", "back"],
          required: true,
        },
        href: { kind: "text" },
        confirm: { kind: "boolean" },
      },
      variants: {
        by: "kind",
        cases: ["link", "close", "back"].map((value) => ({
          value,
          fields: {
            kind: {
              kind: "choice",
              options: value === "link" ? ["link"] : ["close", "back"],
              required: true,
            },
            ...(value === "link"
              ? {
                  href: { kind: "text", required: true },
                  note: { kind: "text", required: true },
                }
              : {
                  confirm: { kind: "boolean" },
                  note: { kind: "number", signed: true, required: true },
                }),
          },
        })),
      },
    },
    {
      name: "state",
      kind: "object",
      fields: {
        ok: { kind: "boolean", required: true },
        value: { kind: "number", signed: true },
        error: { kind: "text" },
      },
      variants: {
        by: "ok",
        cases: [
          {
            value: true,
            fields: {
              ok: { kind: "boolean", required: true },
              value: { kind: "number", signed: true, required: true },
            },
          },
          {
            value: false,
            fields: {
              ok: { kind: "boolean", required: true },
              error: { kind: "text", required: true },
            },
          },
        ],
      },
    },
    { name: "data-id", kind: "text" },
  ]);
  expect(card.template).toBe(
    '<{tag} title="Title" open={false} onClose={() => {}} save={async () => {}} rows={[]} at={{ x: 0, name: "Name" }} />',
  );
  expect(card.problem).toBeUndefined();
  expect(tag).toMatchObject({
    id: "/src/ui/tag#default",
    name: "Tag",
    export: "default",
    container: false,
    text: true,
    template: "<{tag}>Tag</{tag}>",
  });
  expect(chart.problem).toContain("Chart needs");
});

it("takes the configuration into account", async () => {
  const { project, notices } = await findComponents({
    root,
    screens,
    configured: {
      "src/ui/card.tsx#Card": {
        label: "Panel",
        group: "Cards",
        props: { title: "New", tone: "loud" },
        parents: ["Stack"],
        hidden: ["level"],
        children: "none",
        presets: [{ label: "Calm", props: { tone: "calm" } }],
      },
      "src/ui/tag.tsx#Spare": { insert: false },
      "src/nowhere.tsx": {},
    },
  });
  const [card, spare] = project.components;
  expect(card).toMatchObject({
    id: "/src/ui/card#Card",
    label: "Panel",
    group: "Cards",
    container: false,
    text: false,
    parents: ["Stack"],
    decided: true,
    hiddenProps: ["level"],
    presetLabels: ["Calm"],
  });
  expect(card.template).toContain('title="New" open={false}');
  expect(card.presets?.[0].id).toBe("/src/ui/card#Card:0");
  expect(card.presets?.[0].template).toContain('tone="calm"');
  expect(spare).toMatchObject({ name: "Spare", hidden: true });
  expect(notices).toEqual([expect.stringContaining("src/nowhere.tsx")]);
});

it("says what a screen takes, and keeps the answer until a file changes", async () => {
  const cache = join(root, "cache");
  const request = { root, screens };
  expect(await readFound(cache, request)).toBeUndefined();
  const scanner = new Scanner(root);
  const scanned = scanner.scan(request);
  const { found: first } = scanned;
  await keepFound(cache, request, scanned);
  expect(first.screenProps["src/screens/home.tsx"]).toEqual([
    {
      name: "user",
      type: "{ name: string; }",
      optional: false,
      sample: { name: "Name" },
    },
    {
      name: "note",
      type: "string | undefined",
      optional: true,
      sample: "Note",
    },
  ]);
  expect(await readFound(cache, request)).toMatchObject({
    found: first,
    fresh: true,
  });
  // Touching a file is no change.
  utimesSync(join(root, "src/ui/card.tsx"), new Date(), new Date());
  expect(await readFound(cache, request)).toMatchObject({ fresh: true });
  const more = { root, screens: [...screens, "src/new.tsx"] };
  expect(await readFound(cache, more)).toMatchObject({ fresh: false });
  writeFileSync(
    join(root, "src/ui/tag.tsx"),
    files["src/ui/tag.tsx"].replace("children: string", "wide: boolean"),
  );
  // The old answer does until there is another one, which is quick to find.
  expect(await readFound(cache, request)).toMatchObject({
    found: first,
    fresh: false,
  });
  const next = scanner.scan(request, false).found;
  // The edit server compares these with the files as they are.
  const revision = (path: string) =>
    createHash("sha256")
      .update(readFileSync(join(root, path)))
      .digest("hex");
  const { read } = scanner.scan(request, false);
  expect(read["src/ui/tag.tsx"]).toBe(revision("src/ui/tag.tsx"));
  expect(read["src/ui/tag.tsx"]).not.toBe(scanned.read["src/ui/tag.tsx"]);
  expect(read["src/ui/card.tsx"]).toBe(scanned.read["src/ui/card.tsx"]);
  expect(next.project.components[1].fields).toEqual([
    { name: "wide", kind: "boolean", required: true },
  ]);
});

it("knows what the files declare and what renders what", () => {
  const dir = mkdtempSync(join(tmpdir(), "nox-circle-"));
  const element = `declare const memo: <P>(render: (props: P) => Element) => (props: P) => Element;\n`;
  const parts = {
    "src/react.ts": files["src/react.ts"],
    "tsconfig.json": files["tsconfig.json"],
    "src/home.tsx": `import type { Element } from "./react";
import { Outer } from "./parts";
${element}function Plain(props: { look?: "a" | "b"; children?: string }): Element { return <Outer />; }
export default function Home() { return <Plain look="a" />; }
`,
    "src/parts/index.ts":
      'export { Outer } from "./outer";\nexport * from "./inner";\n',
    "src/parts/outer.tsx": `import type { Element } from "../react";
import { Inner } from ".";
${element}export const Outer = memo((props: { size?: number }) => <Inner />);
`,
    "src/parts/inner.tsx": `import type { Element } from "../react";
export function Inner(props: { size?: number }): Element { return <p />; }
`,
  };
  for (const [name, text] of Object.entries(parts)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  try {
    const { project } = findComponents({
      root: dir,
      screens: ["src/home.tsx"],
    });
    expect(project.locals).toMatchObject([
      {
        name: "Plain",
        modules: ["/src/home"],
        hidden: true,
        fields: [{ name: "look", kind: "choice", options: ["a", "b"] }],
      },
    ]);
    expect(project.renders).toMatchObject({
      "/src/home#Home": ["/src/home#Plain"],
      "/src/home#Plain": ["/src/parts/outer#Outer"],
      "/src/parts/outer#Outer": ["/src/parts/inner#Inner"],
    });
    // One that comes through another file is still the one that `renders` tells about.
    expect(project.components).toMatchObject([
      { name: "Outer", declared: "/src/parts/outer#Outer" },
    ]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("tells how the app imports its files", async () => {
  const { project } = await findComponents({ root, screens });
  expect(project.imports).toEqual({ ending: "", alias: false });
});

it("reads aliases of Vite, and none that leave the root", () => {
  expect(
    aliasesOf("/nowhere/app", {
      "~": "/nowhere/app/lib",
      "@else": "/nowhere/else",
      react: "preact/compat",
    }),
  ).toEqual([["~/", "/lib/"]]);
});

it("finds the errors of types that a draft adds", () => {
  const path = join(root, "src/checked.tsx");
  const base = `import { Card } from "./ui/card";
const old: number = "a";
export const save = (text: string) => text.trim();
export const card = Card;
`;
  const scanner = new Scanner(root);
  const check = (source: string) =>
    scanner.check({ root, screens: [] }, [{ path, source, base }]);
  expect(check(base)).toEqual([]);
  // An import that is not used yet is fine.
  const more = `import { Row } from "./ui/roots";\n${base}`;
  expect(check(more)).toEqual([]);
  expect(check(`${base}save(5);\n`)).toEqual([
    {
      path,
      line: 5,
      message:
        "Argument of type 'number' is not assignable to parameter of type 'string'.",
    },
  ]);
  // Both tags have the name, which is one error.
  const lost = `${base}export const lost = (\n  <Lost>\n    x\n  </Lost>\n);\n`;
  const found = check(lost)!.filter((e) => e.message.includes("'Lost'"));
  expect(found.map((e) => e.line)).toEqual([6]);
  expect(check(base)).toEqual([]);
});

/** An app of its own, whose files the test can name. Returns what a draft of some of them breaks. */
function appOf(texts: Record<string, string>) {
  const app = mkdtempSync(join(tmpdir(), "nox-importers-"));
  const write = (name: string, text: string) => {
    mkdirSync(dirname(join(app, name)), { recursive: true });
    writeFileSync(join(app, name), text);
  };
  for (const [name, text] of Object.entries({
    "package.json": "{}",
    "tsconfig.json":
      '{ "compilerOptions": { "strict": true, "jsx": "preserve", "paths": { "@/*": ["./src/*"] } }, "include": ["src"] }',
    ...texts,
  }))
    write(name, text);
  const scanner = new Scanner(app);
  const check = (drafts: Record<string, string>) =>
    scanner
      .check(
        { root: app, screens: [] },
        Object.entries(drafts).map(([name, source]) => ({
          path: join(app, name),
          base: texts[name] ?? "",
          source,
        })),
      )!
      .map((e) => `${e.path.slice(app.length + 1)}:${e.line} ${e.message}`);
  return { check, write };
}

it("finds what a draft breaks in the files that import it", () => {
  const row = (props: string, body = "null") =>
    `export type RowProps = { ${props} };\nexport function Row(props: RowProps) { return ${body} as never; }\n`;
  const { check, write } = appOf({
    "src/row.ts": row("name: string"),
    // No screen leads here. Its first error is its own.
    "src/main.ts": `import { Row } from "@/row";\nconst old: number = "a";\nRow({ name: "a" });\n`,
    "src/other.ts": `export const other: number = "b";\n`,
  });
  expect(check({ "src/row.ts": row("name: string; id?: 1") })).toEqual([]);
  const broken = [
    expect.stringMatching(/^src\/main\.ts:3 [^]*'id' is missing in type/),
  ];
  expect(check({ "src/row.ts": row("name: string; id: 1") })).toEqual(broken);
  // Only the inside is another.
  expect(check({ "src/row.ts": row("name: string", "1") })).toEqual([]);
  // The file that uses it is part of the draft, and right again.
  expect(
    check({
      "src/row.ts": row("name: string; id: 1"),
      "src/main.ts": `import { Row } from "@/row";\nRow({ name: "a", id: 1 });\n`,
    }),
  ).toEqual([]);
  // A file that came since is seen as well.
  write("src/new.ts", `import { Row } from "./row";\nRow({ name: "b" });\n`);
  expect(check({ "src/row.ts": row("name: string; id: 1") })).toEqual([
    ...broken,
    expect.stringMatching(/^src\/new\.ts:2 /),
  ]);
});

it("follows what a file hands on from a draft", () => {
  const { check } = appOf({
    "src/size.ts": "export const size = () => 1;\nexport type S = number;\n",
    "src/index.ts": 'export * from "./size";\n',
    "src/double.ts":
      'import { size } from "./index";\nexport const double = () => size();\n',
    "src/use.ts":
      'import { double } from "./double";\nexport const n: number = double();\n',
    "src/apart.ts":
      'import type { S } from "./size";\nconst text: string = 1;\nexport const s: S = 1;\n',
  });
  expect(
    check({
      "src/size.ts":
        'export const size = () => "1";\nexport type S = number;\n',
    }),
  ).toEqual(["src/use.ts:2 Type 'string' is not assignable to type 'number'."]);
});

it("checks those that import the draft itself first, and not more than 40", () => {
  const users = Array.from({ length: 45 }, (_, i) => [
    `src/u${i + 10}.ts`,
    `import { size } from "./size";\nexport const n${i}: number = size;\n`,
  ]);
  const { check } = appOf({
    "src/size.ts": "export const size = 1 as number;\n",
    // By name it is the first one.
    "src/a.ts": 'import { n0 } from "./u10";\nexport const a = n0;\n',
    ...Object.fromEntries(users),
  });
  const found = check({
    "src/size.ts": 'export const size = "a" as string;\n',
  });
  expect(found).toHaveLength(40);
  expect(found.every((text) => text.startsWith("src/u"))).toBe(true);
});

it("checks every file of a draft, and is not stopped by one without types", () => {
  const file = (name: string, base: string, source: string) => ({
    path: join(root, "src", name),
    base,
    source,
  });
  const scanner = new Scanner(root);
  const check = (...files: ReturnType<typeof file>[]) =>
    scanner
      .check({ root, screens: [] }, files)!
      .map((e) => `${e.path.split("/").at(-1)}:${e.line} ${e.message}`);
  const size = file(
    "size.tsx",
    `export const size = (n: number) => n;\n`,
    `export const size = (n: string) => n;\nexport const more: number = "a";\n`,
  );
  const use = file(
    "use.tsx",
    `export const one = 1;\n`,
    `import { size } from "./size";\nexport const one = size(1);\n`,
  );
  const sheet = file("use.module.css", ".a { gap: 4px }", ".a { gap: 9px }");
  // The other one is new in the draft.
  for (const { path, base } of [size, sheet]) writeFileSync(path, base);
  const words = [
    "size.tsx:2 Type 'string' is not assignable to type 'number'.",
    "use.tsx:2 Argument of type 'number' is not assignable to parameter of type 'string'.",
  ];
  expect(check(size, use)).toEqual(words);
  expect(check(sheet, size, use)).toEqual(words);
  expect(check(use, sheet, size)).toEqual([...words].reverse());
  expect(check(sheet)).toEqual([]);
});
