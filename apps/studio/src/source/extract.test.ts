import { format } from "prettier";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { applyBatch, extractFile } from "./commands";
import { EditError } from "./error";
import type { Format } from "./style";
import { inspect } from "./tsx";

const source = `"use client";
import { memo, useState, type ReactNode } from "react";
import { Box, Stack, Text } from "@lesomnus/nox";
import * as React from "react";

type Item = { name: string; price: number; tags: string[]; note?: string };
interface Props {
  title: string;
  size?: "sm" | "md";
  tone?: string;
  items: Item[];
  children: ReactNode;
  user: { name: string } | null;
  owner: { name: string };
  onSave: (name: string) => void;
}
const steps = [
  { label: "One", done: true, count: 1 },
  { label: "Two", done: false, count: 2 },
];
const colors = ["red", "blue"];
export default function Screen({
  title,
  size = "sm",
  tone,
  items,
  children,
  user,
  owner,
  onSave,
}: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [picked, pick] = useState<string | null>(null);
  const [chosen] = React.useState<string>("");
  const heading = "Orders of this month";
  const align = "center" as const;
  const level = "lg";
  const total = items.length * 2;
  const { name: ownerName } = owner;
  const save = () => setOpen(false);
  let changing = 1;
  if (text === "a") changing++;
  return (
    <Stack gap={8}>
      <Stack id="plain" gap={4}>
        <Text>Nothing from outside</Text>
        <Text lines={2}>Two</Text>
      </Stack>
      <Text id="line">{title}</Text>
      <Stack id="props" gap={size === "sm" ? 4 : 8}>
        <Text>{title}</Text>
        {children}
        <button onClick={() => onSave(title)}>{open ? "Open" : "Closed"}</button>
        <Text>{heading}</Text>
        <Text>{ownerName}</Text>
      </Stack>
      <Stack id="literal" gap={level}>
        <Text>{level}</Text>
      </Stack>
      {steps.map((step, index) => (
        <Stack id="step" key={step.label} gap={4}>
          <Text>{step.label}</Text>
          <Text>{index + step.count}</Text>
          {step.done && <Text>Done</Text>}
        </Stack>
      ))}
      {colors.map((color) => <Text id="color" key={color}>{color}</Text>)}
      {items.map(({ name, price, note }) => (
        <Stack id="fields" key={name}>
          <Text>{name}</Text>
          <Text>{price.toFixed(2)}</Text>
        </Stack>
      ))}
      {items.map((item) => (
        <Text id="item" key={item.name}>{item.note ?? item.name}</Text>
      ))}
      {items.length > 0 && <Box id="list" padding={4}>{items.map((i) => <Text key={i.name}>{i.name}</Text>)}</Box>}
      <Text id="first">One</Text>
      <Text id="second">Two {title}</Text>
      <Text id="missing">{tone}</Text>
      {user && <Text id="narrow">{user.name}</Text>}
      <Text id="setter"><button onClick={() => setText("")}>Clear</button></Text>
      <Text id="function"><button onClick={save}>Save</button></Text>
      <Text id="derived">{total}</Text>
      <Text id="asserted">{align}</Text>
      <Text id="mutable">{changing}</Text>
      <Text id="compared">{text}</Text>
      <Text id="hook">{React.useId()}</Text>
      <Text id="picked">{picked}</Text>
      <Text id="chosen">{chosen}</Text>
      <Text id="local">{memo(Text) ? ownerName : picked}</Text>
    </Stack>
  );
}
`;
const settings: Format[] = [
  {},
  { printWidth: 50 },
  {
    semi: false,
    singleQuote: true,
    trailingComma: "none",
    bracketSpacing: false,
    useTabs: true,
  },
  { tabWidth: 4, printWidth: 60 },
];
const pretty = (text: string, settings: Format) =>
  format(text, { parser: "typescript", ...settings });
/** The element with an ID, however often it is on the screen. */
function find(text: string, id: string) {
  const at = text.search(new RegExp(`id=["']${id}["']`));
  const { layers } = inspect(text).model;
  const layer = layers.filter((l) => l.start < at && at < l.end).at(-1)!;
  return { id: layer.id, scope: layer.scope };
}

/** What the compiler says about files next to this one. */
const known = new Map<string, ts.SourceFile | undefined>();
function problems(files: Record<string, string>, index = 0) {
  // The layout means nothing to the compiler.
  if (index) return [];
  const folder = `${process.cwd()}/apps/studio/src/source/`;
  const options: ts.CompilerOptions = {
    ...ts.parseJsonConfigFileContent(
      ts.readConfigFile("tsconfig.json", ts.sys.readFile).config,
      ts.sys,
      process.cwd(),
    ).options,
    noEmit: true,
    noUnusedLocals: false,
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists } = host;
  const own = (path: string) =>
    path.startsWith(folder) ? files[path.slice(folder.length)] : undefined;
  host.fileExists = (path) => own(path) !== undefined || fileExists(path);
  host.getSourceFile = (path, target) => {
    const text = own(path);
    if (text !== undefined)
      return ts.createSourceFile(path, text, target, true);
    if (!known.has(path)) known.set(path, getSourceFile(path, target));
    return known.get(path);
  };
  const program = ts.createProgram(
    Object.keys(files).map((name) => folder + name),
    options,
    host,
  );
  return Object.keys(files).flatMap((name) => {
    const file = program.getSourceFile(folder + name)!;
    return [
      ...program.getSyntacticDiagnostics(file),
      ...program.getSemanticDiagnostics(file),
    ].map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  });
}

describe("a component made of elements of a screen", () => {
  const good = [
    "plain",
    "line",
    "props",
    "literal",
    "step",
    "color",
    "list",
    "chosen",
    "first",
    "fields",
  ];
  for (const [index, format] of settings.entries())
    it.each(good)(
      `%s compiles and is formatted (${index})`,
      async (id) => {
        const text = await pretty(source, format);
        const command = {
          ...find(text, id),
          name: "NewPart",
          ...(id === "first" && { to: find(text, "second").id }),
        };
        const options = { format };
        const own = applyBatch(
          text,
          [{ type: "extract", ...command }],
          options,
        ).source;
        expect(own).toBe(await pretty(own, format));
        expect(problems({ "screen.tsx": own }, index)).toEqual([]);
        if (id === "list") {
          expect(() => extractFile(text, command, options)).toThrow(/Item is/);
          return;
        }
        const part = extractFile(text, command, options);
        const rest = applyBatch(
          text,
          [{ type: "extract", ...command, module: "./new-part" }],
          options,
        ).source;
        expect(part).toBe(await pretty(part, format));
        expect(rest).toBe(await pretty(rest, format));
        expect(
          problems({ "screen.tsx": rest, "new-part.tsx": part }, index),
        ).toEqual([]);
      },
      60_000,
    );

  it.each([
    ["missing", /type of tone/],
    ["narrow", /type of user/],
    ["setter", /^setText belongs/],
    ["function", /type of save/],
    ["derived", /type of total/],
    ["asserted", /type of align/],
    ["mutable", /type of changing/],
    ["compared", /type of text/],
    ["hook", /^useId belongs/],
  ])("%s says why it stays", (id, reason) => {
    const command = { ...find(source, id), name: "NewPart" };
    expect(() => applyBatch(source, [{ type: "extract", ...command }])).toThrow(
      reason,
    );
    expect(() => extractFile(source, command)).toThrow(EditError);
  });

  it("takes the imports along that the screen does not need any more", () => {
    const text = `import type { FC } from "react";
import icons, { Star } from "./icons";
import { Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <main>
      <Text>{(Star as FC) ? icons.a : 1}</Text>
    </main>
  );
}
`;
    const command = { id: "n0", name: "Part" };
    expect(extractFile(text, command)).toBe(`import type { FC } from "react";
import icons, { Star } from "./icons";
import { Text } from "@lesomnus/nox";

export function Part() {
  return <Text>{(Star as FC) ? icons.a : 1}</Text>;
}
`);
    const { source: rest } = applyBatch(text, [
      { type: "extract", ...command, module: "./part" },
    ]);
    expect(rest).toBe(`import { Part } from "./part";

export default function Screen() {
  return (
    <main>
      <Part />
    </main>
  );
}
`);
  });
});
