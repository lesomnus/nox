import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import * as nox from "@lesomnus/nox";
import { themeTokens } from "../../src/primitives/tokens";
import { baseline } from "./baseline";
import {
  domEvents,
  elementAttributes,
  globalAttributes,
  svgAttributes,
} from "./native";
import {
  available,
  catalogVersion,
  categories,
  componentNames,
  components,
  lintScreen,
  nestingProblem,
  palette,
  presets,
  suitsOf,
  type PropField,
} from "./index";

const root = resolve(import.meta.dirname, "../..");
const probe = resolve(root, "tooling/catalog/__probe.tsx");

/** Type-check generated code against the public TypeScript API. */
function check(code: string) {
  const { config } = ts.readConfigFile(
    resolve(root, "tsconfig.json"),
    ts.sys.readFile,
  );
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => file === probe || fileExists(file);
  host.readFile = (file) => (file === probe ? code : readFile(file));
  host.getSourceFile = (file, ...rest) =>
    file === probe
      ? ts.createSourceFile(file, code, ts.ScriptTarget.ES2022, true)
      : getSourceFile(file, ...rest);
  const program = ts.createProgram([probe], options, host);
  const source = program.getSourceFile(probe)!;
  return { checker: program.getTypeChecker(), program, source };
}

type PropType = {
  literals: Set<string>;
  open: boolean;
  number: boolean;
  boolean: boolean;
  callable: boolean;
  required: boolean;
  own: boolean;
};
const globals = [
  "inherit",
  "initial",
  "revert",
  "revert-layer",
  "unset",
  "-moz-initial",
];

/** Values an editor could write as a literal. */
const isStatic = (prop: PropType) =>
  prop.open || prop.number || prop.boolean || prop.literals.size > 0;

const types = new Map<string, Map<string, PropType>>();
let snippetErrors: string[];

beforeAll(() => {
  const code = [
    'import * as Nox from "@lesomnus/nox";',
    'import type { ComponentProps } from "react";',
    ...componentNames.map(
      (name) => `type ${name}_ = ComponentProps<typeof Nox.${name}>;`,
    ),
    ...palette.map(
      ({ component, snippet }, i) =>
        `export const snippet${i} = ${snippet(`Nox.${component}`)};`,
    ),
  ].join("\n");
  const { checker, program, source } = check(code);
  snippetErrors = program
    .getSemanticDiagnostics(source)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  for (const statement of source.statements) {
    if (!ts.isTypeAliasDeclaration(statement)) continue;
    const type = checker.getTypeAtLocation(statement.name);
    const variants = type.isUnion() ? type.types : [type];
    const props = new Map<string, PropType>();
    for (const variant of variants)
      for (const symbol of checker.getPropertiesOfType(variant)) {
        const known = props.get(symbol.name);
        const result: PropType = known ?? {
          literals: new Set(),
          open: false,
          number: false,
          boolean: false,
          callable: false,
          required: true,
          own: false,
        };
        const value = checker.getTypeOfSymbolAtLocation(symbol, statement);
        for (const part of value.isUnion() ? value.types : [value]) {
          if (part.isStringLiteral()) result.literals.add(part.value);
          else if (part.flags & ts.TypeFlags.String || part.isIntersection())
            result.open = true;
          if (part.flags & ts.TypeFlags.NumberLike) result.number = true;
          if (part.flags & ts.TypeFlags.BooleanLike) result.boolean = true;
          if (part.getCallSignatures().length) result.callable = true;
        }
        if (symbol.flags & ts.SymbolFlags.Optional) result.required = false;
        if (
          symbol.declarations?.some((d) =>
            d.getSourceFile().fileName.startsWith(resolve(root, "src")),
          )
        )
          result.own = true;
        props.set(symbol.name, result);
      }
    // A prop missing from one variant is not required by the component.
    for (const [name, prop] of props)
      if (!variants.every((v) => checker.getPropertyOfType(v, name)))
        prop.required = false;
    types.set(statement.name.text.slice(0, -1), props);
  }
}, 60_000);

/** Slots for whole parts of a screen, where a bare string makes no sense. */
const elementSlots = [
  "FilterBar.search",
  "FilterBar.actions",
  "LinkButton.trailing",
  "LinkButton.icon",
  "LinkButton.leading",
  "ResourceLink.trailing",
  "ResourceLink.icon",
  "ResourceLink.leading",
  "ValueMenu.header",
  "ValueMenu.footer",
  "ValueMenu.valueIcon",
  "Dialog.decoration",
  "AppShell.navigation",
  "PageToolbar.actions",
  "PageToolbar.center",
  "ListPage.toolbar",
  "DetailPage.toolbar",
  "SectionHeading.actions",
  "Comment.avatar",
  "Comment.actions",
  "Comment.reactions",
  "CommentComposer.toolbar",
  "CommentComposer.submitIcon",
  "CommentComposer.suggestions",
  "Badge.icon",
  "Stat.trailing",
  "List.empty",
  "EmptyState.icon",
  "EmptyState.actions",
  "Alert.icon",
  "Alert.actions",
  "TreeItem.leading",
  "TreeItem.trailing",
  "ListItem.leading",
  "ListItem.trailing",
  "ListItem.actions",
  "MediaCard.media",
  "MediaCard.topStart",
  "MediaCard.topEnd",
  "MediaCard.center",
  "MediaCard.actions",
  "PageHeader.breadcrumb",
  "PageHeader.leading",
  "PageHeader.actions",
  "PageHeader.tabs",
  "DangerZoneRow.action",
];

describe.each(componentNames)("%s", (name) => {
  const info = components[name];
  it("matches the public props", () => {
    expect(nox).toHaveProperty(name);
    const props = types.get(name)!;
    const problems: string[] = [];
    const described = new Set([
      ...Object.keys(info.props),
      ...Object.keys(info.slots),
      ...Object.keys(info.bindings),
      ...Object.keys(info.events),
      ...info.omitted,
    ]);
    // TypeScript accepts every data attribute in JSX.
    for (const key of described)
      if (!props.has(key) && !key.startsWith("data-"))
        problems.push(`${key} is not a prop`);
    for (const [key, prop] of props) {
      if (prop.required && !described.has(key))
        problems.push(`${key} is required but not described`);
      if (prop.own && !described.has(key) && key !== "ref")
        problems.push(`${key} is new and not described`);
    }
    const left = new Set([
      ...Object.keys(info.props),
      ...info.omitted,
      ...globalAttributes,
      ...elementAttributes,
      ...(name === "Icon" ? svgAttributes : []),
    ]);
    // A binding or a slot that also takes a literal needs a field for it.
    for (const [key, prop] of props)
      if (
        isStatic(prop) &&
        !left.has(key) &&
        !key.startsWith("aria-") &&
        key !== "children" &&
        !elementSlots.includes(`${name}.${key}`)
      )
        problems.push(`${key} takes a literal but has no field`);
    if (info.interactive && !info.props["aria-label"] && !info.props.label)
      problems.push("has no field for its accessible name");
    // Code is refused for a handler that neither the component nor the DOM has.
    for (const key of props.keys())
      if (
        /^on[A-Z]/.test(key) &&
        !described.has(key) &&
        !domEvents.includes(key) &&
        !domEvents.includes(key.replace(/Capture$/, ""))
      )
        problems.push(`${key} is a handler that nobody describes`);
    for (const key of Object.keys(info.events))
      if (!props.get(key)?.callable) problems.push(`${key} is not callable`);
    for (const [key, field] of Object.entries(info.props)) {
      const prop = props.get(key);
      if (prop) problems.push(...mismatches(key, field, prop));
      if (prop?.required && !field.required)
        problems.push(`${key} is required`);
    }
    expect(problems).toEqual([]);
  });
});

function mismatches(key: string, field: PropField, prop: PropType) {
  const problems: string[] = [];
  const literals = [...prop.literals].filter((v) => !globals.includes(v));
  const need = (ok: boolean, message: string) => {
    if (!ok) problems.push(`${key} ${message}`);
  };
  if (field.kind === "choice") {
    for (const option of field.options)
      need(prop.open || literals.includes(option), `has no option ${option}`);
    // Vendor-specific CSS keywords are not useful choices.
    if (!prop.open)
      for (const value of literals)
        need(field.options.includes(value), `is missing option ${value}`);
  }
  if (field.kind === "boolean") need(prop.boolean, "is not a boolean");
  if (field.kind === "number" || field.kind === "space")
    need(prop.number, "is not a number");
  if (field.kind === "text") need(prop.open, "is not free text");
  if (field.css || field.fractions) need(prop.open, "does not take raw CSS");
  for (const keyword of field.keywords ?? [])
    need(literals.includes(keyword), `has no keyword ${keyword}`);
  if (field.tokens)
    for (const token of Object.keys(themeTokens[field.tokens]))
      need(literals.includes(token), `has no token ${token}`);
  if (typeof field.default === "string" && field.kind === "choice")
    need(field.options.includes(field.default), "has an unknown default");
  if (field.kind === "breakpoints")
    for (const [name, nested] of Object.entries(field.fields))
      need(!!nested.responsive, `lists ${name}, which is not responsive`);
  return problems;
}

it("writes no default at an insert", () => {
  const written: string[] = [];
  for (const { id, component, snippet, starter = "" } of palette) {
    const code = `<>${snippet(component)}${starter}</>`;
    const source = ts.createSourceFile(
      "a.tsx",
      code,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TSX,
    );
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText();
        const props: Record<string, { default?: unknown }> =
          components[tag as keyof typeof components]?.props ?? {};
        for (const attribute of node.attributes.properties) {
          if (!ts.isJsxAttribute(attribute)) continue;
          const name = attribute.name.getText();
          const usual = props[name]?.default;
          const text = attribute.initializer?.getText() ?? "true";
          const value = text.replace(/^\{(.*)\}$/s, "$1");
          if (usual !== undefined && value === JSON.stringify(usual))
            written.push(`${id}: ${tag} ${name}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(written).toEqual([]);
});
it("offers snippets that compile with the public API", () => {
  expect(snippetErrors).toEqual([]);
});

it("has unique ids, known references and existing examples", () => {
  const ids = [...componentNames.map((n) => components[n].id)];
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(palette.map((p) => p.id)).size).toBe(palette.length);
  const src = resolve(root, "src");
  const slug = (text: string) =>
    text
      .replace(/([a-z\d])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .replace(/[^a-z\d]+/g, "-");
  const stories = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".stories.tsx"))
    .flatMap((file) => {
      const code = readFileSync(resolve(src, file), "utf8");
      const title = /title:\s*"([^"]+)"/.exec(code)?.[1] ?? "";
      return [...code.matchAll(/^export const (\w+)/gm)].map(
        ([, name]) =>
          `${title.toLowerCase().replace(/[^a-z\d]+/g, "-")}--${slug(name)}`,
      );
    });
  for (const name of componentNames) {
    const info = components[name];
    expect(stories, name).toContain(info.example);
    expect(categories).toContain(info.category);
    const references = [
      ...(info.parents ?? []),
      ...Object.values(info.slots).flatMap((slot) =>
        slot.accepts === "any" ? [] : slot.accepts,
      ),
    ].filter((reference) => /^[A-Z]/.test(reference));
    for (const reference of references)
      expect(componentNames, name).toContain(reference);
  }
});

it("keeps every published entry until the next major version", () => {
  expect(baseline.major).toBe(Number(catalogVersion.split(".")[0]));
  for (const [name, fields] of Object.entries(baseline.components)) {
    expect(componentNames).toContain(name);
    const info = components[name as keyof typeof components];
    expect(
      Object.keys({ ...info.props, ...info.slots, ...info.bindings }),
    ).toEqual(expect.arrayContaining([...fields]));
  }
});

it("is plain data", () => {
  // Catalog data crosses a JSON boundary between the server and the canvas.
  expect(JSON.parse(JSON.stringify(components))).toEqual(components);
});

describe("nesting", () => {
  it("limits what a container accepts", () => {
    expect(available("Stack")).toContain("Spacer");
    expect(available("Stack")).not.toContain("GridItem");
    expect(available("Box")).not.toContain("Spacer");
    expect(available("Layer")).toContain("LayerItem");
    expect(available("Button").sort()).toEqual(["Icon", "Skeleton", "Text"]);
    expect(available("SectionGroup").sort()).toEqual([
      "Section",
      "SectionColumn",
      "SectionGroup",
      "TableSection",
    ]);
    expect(available("SectionColumn")).not.toContain("SectionColumn");
    for (const outer of ["Stack", "Section", "SectionLayout", "div"])
      expect(nestingProblem("SectionColumn", [outer])).toBe(
        "SectionColumn belongs directly inside SectionGroup.",
      );
    expect(suitsOf("SectionGroup")[0]).toBe("Section");
    for (const name of Object.keys(presets))
      expect(nestingProblem(name, [])).toBeUndefined();
  });
  it("finds a control inside another control at any depth", () => {
    expect(nestingProblem("Button", ["Button", "Text"])).toMatch(
      /can only hold|cannot be inside/,
    );
    const action = { name: "Section", props: { as: "button" } };
    expect(nestingProblem("Switch", [action, "Stack"])).toContain(
      "cannot be inside Section",
    );
    expect(nestingProblem("Switch", ["Section", "Stack"])).toBeUndefined();
  });
  it("keeps what holds controls out of a control", () => {
    for (const outer of ["a", "button", "Button", "LinkButton"])
      for (const name of ["FormField", "Form", "Dialog", "Drawer"])
        expect(nestingProblem(name, [outer])).toBeTruthy();
    expect(nestingProblem("Dialog", ["a", "Stack"])).toBe(
      "Dialog cannot be inside a. A control cannot contain another control.",
    );
    expect(nestingProblem("Switch", ["Form", "FormField"])).toBeUndefined();
    expect(nestingProblem("FormField", ["Dialog", "Form"])).toBeUndefined();
  });
  it("keeps the parts of a discussion where they work", () => {
    expect(nestingProblem("CommentActions", ["Stack"])).toBe(
      "CommentActions belongs directly inside Comment.",
    );
    expect(nestingProblem("CommentActions", ["Comment"], "actions")).toBe(
      undefined,
    );
    expect(nestingProblem("Stack", ["Comment"], "author")).toMatch(
      /^The author of Comment can only hold text, /,
    );
    expect(available("Text")).toContain("Mention");
    for (const name of ["CommentThread", "CommentActions", "ReactionPicker"])
      expect(nestingProblem(name, ["Button", "Comment"])).toContain(
        "cannot be inside Button",
      );
    // It renders a form.
    for (const outer of ["Form", "form", "CommentComposer"])
      expect(nestingProblem("CommentComposer", [outer, "Box"])).toBe(
        "CommentComposer is a form, and a form cannot be inside another form.",
      );
    const part = { name: "Form", props: { as: "fieldset" } };
    expect(nestingProblem("CommentComposer", [part])).toBeUndefined();
    expect(nestingProblem("CommentComposer", ["CommentThread"])).toBe(
      undefined,
    );
  });
  it("reports missing names, content and app connections", () => {
    const messages = lintScreen({
      name: "Stack",
      children: [
        {
          name: "Button",
          children: [{ name: "Icon", props: { name: "add" } }],
        },
        { name: "Image", props: { src: "/a.png" } },
        { name: "Switch", props: { label: "Digest" } },
        {
          name: "Button",
          props: { "aria-label": "Add" },
          children: [{ name: "Icon", props: { name: "add" } }],
        },
      ],
    });
    expect(messages).toEqual([
      { path: [0], message: "An icon-only button needs an aria-label." },
      { path: [1], message: "Image needs alt." },
      { path: [2], message: "Connect checked of Switch in the app." },
      { path: [2], message: "Connect onChange of Switch in the app." },
    ]);
  });
});

describe("example screens", () => {
  const directory = resolve(root, "apps/studio/fixtures");
  it.each(["profile", "search-list", "detail", "settings", "gallery"])(
    "%s uses only Nox and React, without layout styles",
    (name) => {
      const code = readFileSync(resolve(directory, `${name}.tsx`), "utf8");
      const file = ts.createSourceFile(
        name,
        code,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TSX,
      );
      const imports = file.statements
        .filter(ts.isImportDeclaration)
        .map((s) => (s.moduleSpecifier as ts.StringLiteral).text);
      expect(["@lesomnus/nox", "react"]).toEqual(
        expect.arrayContaining(imports),
      );
      expect(code).toMatch(/^export default function \w+\(\)/m);
      expect(code).not.toMatch(/\b(className|style)=/);
    },
  );
});
