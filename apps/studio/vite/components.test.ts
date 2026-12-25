import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { aliasesOf, findComponents } from "./components";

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
export function Card(props: {
  title: string; tone?: Tone; level?: number; open: boolean; icon?: ReactNode;
  onClose: () => void; save: () => Promise<void>; rows: string[];
  at: { x: number; name: string }; children?: ReactNode; "data-id"?: string;
}): Element { return props as never; }
export function helper(a: string) { return a; }
export const Context = { Provider: 1 };
`,
  "src/ui/tag.tsx": `import type { Element } from "../react";
export default function Tag(props: { children: string }): Element { return props as never; }
export function Chart(props: { node: HTMLCanvasElement; symbol: symbol }): Element { return props as never; }
export function Spare(props: { size?: number }): Element { return props as never; }
`,
  "src/ui/index.ts": 'export * from "./card";\n',
  "src/screens/home.tsx": `import type { Element } from "../react";
import { Card, helper, Context } from "@/ui";
import Label, { Chart } from "../ui/tag";
export default function Home(props: { user: { name: string }; note?: string }): Element { return props as never; }
`,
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
    { name: "title", kind: "text", required: true },
    { name: "tone", kind: "choice", options: ["calm", "loud"] },
    { name: "level", kind: "number", signed: true },
    { name: "open", kind: "boolean", required: true },
    { name: "icon", kind: "text", slot: true },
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
  const first = await findComponents({ root, screens }, cache);
  expect(first.screenProps["src/screens/home.tsx"]).toEqual([
    { name: "user", type: "{ name: string; }", optional: false },
    { name: "note", type: "string | undefined", optional: true },
  ]);
  const started = performance.now();
  expect(await findComponents({ root, screens }, cache)).toEqual(first);
  expect(performance.now() - started).toBeLessThan(200);
  writeFileSync(
    join(root, "src/ui/tag.tsx"),
    files["src/ui/tag.tsx"].replace("children: string", "wide: boolean"),
  );
  const next = await findComponents({ root, screens }, cache);
  expect(next.project.components[1].fields).toEqual([
    { name: "wide", kind: "boolean", required: true },
  ]);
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
