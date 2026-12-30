import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, normalize, relative, resolve } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { themeTokens } from "../../src/primitives/tokens";

const root = resolve(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const guide = read("docs/primitives.md");
const guides = [
  "README.md",
  "llms.txt",
  ...globSync("docs/**/*.md", { cwd: root }),
];

const fences = (text: string, language: string) =>
  [...text.matchAll(/^```(\w+)\n([\s\S]*?)^```/gm)]
    .filter(([, name]) => name === language)
    .map(([, , code]) => code);

const printer = ts.createPrinter({ removeComments: true });
const parse = (code: string) =>
  ts.createSourceFile("reference.ts", code, ts.ScriptTarget.ES2022, true);
/** One spelling per type, however the source breaks its lines. */
const typeText = (node: ts.Node) =>
  printer
    .printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
    .replace(/\s+/g, " ")
    .replace(/^\| /, "");

describe("the reference of docs/primitives.md", () => {
  // Another test keeps this list equal to the source.
  const surface = read("tooling/api/surface.txt")
    .split("\n## ./")[0]
    .split("\n");
  const block = (head: string) => {
    const start = surface.indexOf(head);
    expect(start, head).toBeGreaterThan(-1);
    const end = surface.findIndex((l, i) => i > start && !l.startsWith("  "));
    return surface.slice(start + 1, end).map((line) => line.trim());
  };
  const props = (name: string) =>
    block(`type ${name}`).filter((line) => /^[\w-]+\??: /.test(line));

  const listed = new Map<string, string[]>();
  const aliases = new Map<string, string>();
  const defaults = new Map<string, string>();
  const reference = guide.split("## Reference")[1].split("\n## ")[0];
  for (const statement of parse(fences(reference, "ts").join("\n"))
    .statements) {
    if (!ts.isTypeAliasDeclaration(statement)) continue;
    const { name, type } = statement;
    if (!ts.isTypeLiteralNode(type)) {
      const parameters = statement.typeParameters ? "<T>" : "";
      aliases.set(`${name.text}${parameters}`, typeText(type));
      continue;
    }
    const lines: string[] = [];
    for (const member of type.members) {
      if (!ts.isPropertySignature(member)) continue;
      const prop = member.name.getText();
      lines.push(
        `${prop}${member.questionToken ? "?" : ""}: ${typeText(member.type!)}`,
      );
      // The comment follows the prop on its line.
      const rest = type.getSourceFile().text.slice(member.end);
      const [, value] =
        rest.split("\n")[0].match(/\/\/ default ("[^"]*"|[\w.]+)/) ?? [];
      if (value) defaults.set(`${name.text}.${prop}`, value);
    }
    listed.set(name.text, lines.sort());
  }

  const sizing = props("LayoutItemProps");
  const box = props("BoxProps");
  const surfaceProps = props("SurfaceProps");
  const without = (name: string, ...known: string[][]) =>
    props(name).filter((line) => !known.flat().includes(line));

  it.each([
    ["LayoutItemProps", () => sizing],
    ["SurfaceProps", () => surfaceProps],
    ["BoxProps", () => without("BoxProps", sizing, surfaceProps)],
    ["StackLayout", () => props("StackLayout")],
    ["StackProps", () => without("StackProps", box, props("StackLayout"))],
    ["GridLayout", () => props("GridLayout")],
    ["GridProps", () => without("GridProps", box, props("GridLayout"))],
    ["GridItemProps", () => without("GridItemProps", box)],
    ["TextProps", () => without("TextProps", sizing)],
    ["LayerItemProps", () => without("LayerItemProps", box)],
    ["AspectRatioProps", () => without("AspectRatioProps", box)],
    ["ImageProps", () => without("ImageProps", sizing)],
    ["IconProps", () => props("IconProps")],
    ["DividerProps", () => props("DividerProps")],
    ["ContainerProps", () => without("ContainerProps", box)],
  ])("lists every prop of %s with its type", (name, expected) => {
    expect(listed.get(name)).toEqual(expected().sort());
  });

  it("lists nothing else, and Layer and Spacer have no props", () => {
    expect(listed.size).toBe(15);
    expect(surface).toContain("component Layer(BoxProps)");
    expect(
      block("component Spacer").filter((l) => !l.startsWith("...")),
    ).toEqual([]);
  });

  it("spells the shared types like the source", () => {
    expect([...aliases.keys()].sort()).toEqual(
      [
        ...[
          "BelowRules<T>",
          "BoxElement",
          "ColorValue",
          "FontSizeValue",
          "GridTracks",
        ],
        ...["IconName", "LayerAnchor", "RadiusValue", "SelfAlignment"],
        ...["Size", "Spacing"],
      ].sort(),
    );
    for (const [name, type] of aliases)
      expect(surface).toContain(`type ${name} = ${type}`);
  });

  it("gives the defaults that the components have", () => {
    for (const name of [
      "Text",
      "GridItem",
      "LayerItem",
      "Image",
      "Icon",
      "Divider",
    ])
      for (const line of block(`component ${name}(${name}Props)`)) {
        const [, prop, value] = line.match(/^default (\w+) = (.*)$/)!;
        expect(defaults.get(`${name}Props.${prop}`), `${name} ${prop}`).toBe(
          value,
        );
      }
  });
});

describe("the tokens of docs/primitives.md", () => {
  const css = read("src/theme/tokens.css");
  const light = css.slice(
    css.indexOf(':root[data-ui-theme="light"]'),
    css.indexOf("}", css.indexOf(':root[data-ui-theme="light"]')),
  );
  const values = (text: string) =>
    [...text.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(
      ([, name, value]) => [name, value] as const,
    );
  const themes = {
    dark: new Map(values(css.replace(light, ""))),
    light: new Map([...values(css.replace(light, "")), ...values(light)]),
  };
  function resolveValue(value: string, theme: "dark" | "light"): string {
    const next = value.replace(
      /var\((--[\w-]+)(?:, [^()]*)?\)/g,
      (_, name) => themes[theme].get(name)!,
    );
    return next === value ? value : resolveValue(next, theme);
  }
  const pixels = (value: string) =>
    resolveValue(value, "dark").replace(
      /^calc\((.*)\)$/,
      (_, product: string) =>
        `${product.split("*").reduce((n, part) => n * parseFloat(part), 1)}px`,
    );
  const section = guide.split("## Tokens")[1].split("\n## ")[0];
  const rows = [...section.matchAll(/^\| `([\w-]+)`(.*)\|$/gm)].map(
    ([, name, cells]) => [
      name,
      ...cells
        .split("|")
        .slice(1)
        .map((cell) => cell.trim().replaceAll("`", "")),
    ],
  );

  it("have the colors of both themes", () => {
    const colors = rows.filter((row) => row[1]?.startsWith("#"));
    expect(colors.map(([name, dark, bright]) => [name, dark, bright])).toEqual(
      Object.entries(themeTokens.color).map(([name, value]) => [
        name,
        resolveValue(value, "dark"),
        resolveValue(value, "light"),
      ]),
    );
  });

  it("have the sizes", () => {
    const sizes = rows.filter((row) => !row[1]?.startsWith("#"));
    for (const [column, kind] of [
      [1, "space"],
      [2, "radius"],
      [3, "fontSize"],
      [4, "iconSize"],
    ] as const)
      expect(
        sizes.filter((row) => row[column]).map((row) => [row[0], row[column]]),
      ).toEqual(
        Object.entries(themeTokens[kind])
          .filter(([name]) => name !== "full")
          .map(([name, value]) => [name, pixels(value)]),
      );
    expect(pixels(themes.dark.get("--ui-section-layout-max-width")!)).toBe(
      "600px",
    );
  });
});

describe("the component index", () => {
  const index = read("docs/components.md");
  const names = new Set(
    [...index.matchAll(/`([^`]+)`/g)].flatMap(([, code]) =>
      [...code.matchAll(/\b[A-Z]\w+/g)].map(([name]) => name),
    ),
  );
  const [entry, terminal, editor] = read("tooling/api/surface.txt")
    .split("\n## ./")
    .map((part) =>
      [...part.matchAll(/^component (\w+)/gm)].map(([, name]) => name),
    );

  it("lists every component that the package exports", () => {
    const exported = [...entry, ...terminal, ...editor];
    expect(exported.filter((name) => !names.has(name))).toEqual([]);
    // Icons are listed with Icon in docs/primitives.md.
    expect([...names].filter((name) => !exported.includes(name))).toEqual([]);
  });

  it("sends each line to a guide that mentions one of its components", () => {
    const wrong = index
      .split("\n")
      .map((line) => line.split("|").map((cell) => cell.trim()))
      .filter((cells) => cells.length === 5)
      .filter(([, , use, guide]) => {
        const file = guide.match(/\]\(([^)#]+)/)?.[1];
        if (!file) return false;
        const text = read(normalize(`docs/${file}`));
        return ![...use.matchAll(/`(\w+)/g)].some(([, name]) =>
          new RegExp(`\\b${name}\\b`).test(text),
        );
      })
      .map(([, need]) => need);
    expect(wrong).toEqual([]);
  });
});

describe("samples", () => {
  type Sample = { name: string; code: string; path: string };
  let errors: Map<string, string[]>;
  // The samples of this guide are complete modules, so that an app can paste them.
  const samples = fences(guide, "tsx").map(
    (code, index): Sample => ({
      name: `${index + 1}: ${code.match(/export (?:default )?(?:function|const) (\w+)/)?.[1]}`,
      code,
      path: resolve(root, `tooling/docs/__sample${index}.tsx`),
    }),
  );

  beforeAll(() => {
    const { config } = ts.readConfigFile(
      resolve(root, "tsconfig.json"),
      ts.sys.readFile,
    );
    const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
    const host = ts.createCompilerHost(options);
    const { fileExists, readFile, getSourceFile } = host;
    const virtual = new Map(samples.map(({ path, code }) => [path, code]));
    host.fileExists = (file) => virtual.has(file) || fileExists(file);
    host.readFile = (file) => virtual.get(file) ?? readFile(file);
    host.getSourceFile = (file, target, ...rest) =>
      virtual.has(file)
        ? ts.createSourceFile(file, virtual.get(file)!, target, true)
        : getSourceFile(file, target, ...rest);
    const program = ts.createProgram([...virtual.keys()], options, host);
    errors = new Map(
      samples.map(({ path }) => {
        const source = program.getSourceFile(path)!;
        return [
          path,
          [
            ...program.getSyntacticDiagnostics(source),
            ...program.getSemanticDiagnostics(source),
          ].map(
            (d) =>
              `line ${source.getLineAndCharacterOfPosition(d.start!).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
          ),
        ];
      }),
    );
  }, 120_000);

  it.each(samples)("$name compiles", ({ path, code }) => {
    expect(errors.get(path), code).toEqual([]);
  });
});

describe("links", () => {
  const { files } = JSON.parse(read("package.json")) as { files: string[] };
  const packed = (path: string) =>
    path === "package.json" ||
    files.some((entry) => path === entry || path.startsWith(`${entry}/`));
  const slug = (heading: string) =>
    heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .replace(/\s/g, "-");

  it.each(guides)("%s refers to what the package contains", (file) => {
    // Headings inside of code do not count, and neither do links.
    const plain = (text: string) => text.replace(/^```[\s\S]*?^```/gm, "");
    const broken: string[] = [];
    for (const [, link] of plain(read(file)).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(link)) continue;
      const [path, anchor] = link.split("#");
      const target = path
        ? relative(root, resolve(root, normalize(dirname(file)), path))
        : file;
      if (!packed(target) || !existsSync(resolve(root, target)))
        broken.push(link);
      else if (
        anchor &&
        ![...plain(read(target)).matchAll(/^#+ (.*)$/gm)].some(
          ([, heading]) => slug(heading) === anchor,
        )
      )
        broken.push(link);
    }
    expect(broken).toEqual([]);
  });
});
