// @vitest-environment node
import { expect, it } from "vitest";
import { inspect } from "../src/source/tsx";
import { catalogText, conventionsOf, readCatalog, screenText } from "./context";

it("tells every component with its properties in a small text", () => {
  const catalog = readCatalog();
  const text = catalogText(catalog);
  for (const { name, fields } of catalog.components) {
    const line = text
      .split("\n")
      .find((l) => new RegExp(`^- ${name}[ :]`).test(l))!;
    // What is left out is what many components share, which has a name.
    if (!/SIZING|SURFACE/.test(line))
      for (const field of fields)
        if (field.name !== "data-nox-name") expect(line).toContain(field.name);
  }
  expect(text).toMatch(
    /- Dialog .*\bopen\b.*in code .*onClose: `\(\) => void`/,
  );
  expect(text).toContain(
    "space (xs=4, sm=8, md=12, lg=16, xl=24, 2xl=32, 3xl=48, 4xl=64)",
  );
  // The names alone, if the catalog is of a version that has no sizes.
  expect(catalogText({ ...catalog, sizes: undefined })).toContain(
    "space (xs, sm, md, lg, xl, 2xl, 3xl, 4xl)",
  );
  // What a preset adds, without the texts in it.
  expect(text).toContain('- column: `<Stack gap="sm" />`');
  expect(text).toMatch(/- card: `<Box .*\/>` with Stack, Text/);
  expect(text.length).toBeLessThan(16_000);
});

it("tells the components of the app by their ID", () => {
  const catalog = readCatalog();
  const card = {
    id: "app/card#Card",
    name: "Card",
    fields: [{ name: "tone" }],
  };
  expect(
    catalogText({ ...catalog, project: { components: [card] } }),
  ).toContain("- Card: tone — `app/card#Card`");
});

it("sees how a file is written", () => {
  const module = conventionsOf(`import { Stack } from "@lesomnus/nox";
import styles from "./card.module.css";
export const A = () => <Stack className={styles.card}><p className={styles.note} /></Stack>;`);
  expect(module[0]).toContain(
    "CSS Module ./card.module.css as `styles`, with the classes card, note.",
  );
  expect(module[1]).toBe("It imports from @lesomnus/nox.");
  const utilities = conventionsOf(
    `export const A = () => <div className="mt-4 text-sm md:flex-row"><b className="px-2" /></div>;`,
  );
  expect(utilities).toEqual([
    expect.stringContaining("utility classes such as mt-4, text-sm"),
  ]);
  expect(conventionsOf("export const a = 1;")).toEqual([]);
});

it("lists a component of the app as one layer, unless the task is about it", () => {
  const source = `import { Stack, Text } from "@lesomnus/nox";
const Card = () => <Text>Card</Text>;
export default function Screen() {
  return <Stack><Card /></Stack>;
}`;
  const { wire: model } = inspect(source, "a.tsx");
  const about = (component?: string) =>
    screenText(
      { path: "a.tsx", revision: "r1", source, model },
      { operations: ["set"], code: [], imports: [] },
      ["a.tsx"],
      component,
    ).match(/right away\.(.*)\n\n<layers>\n([^]*)\n<\/layers>/)!;
  expect(about()[2]).toBe("n1 Stack :4\n  x0 Card :4");
  expect(about()[1]).toContain("What is inside Card is not listed");
  expect(about("Screen")[2]).toBe(about()[2]);
  expect(about("Card")[2]).toBe("n0 Text :2");
  expect(about("Card")[1]).toBe("");
});

it("tells which layers a command has to name a scope for", () => {
  const source = `import { Stack, Text } from "@lesomnus/nox";
export default function Screen({ rest }) {
  return <Stack>{[1].map((i) => <Text key={i}>A</Text>)}<Text {...rest} /></Stack>;
}`;
  const { wire: model } = inspect(source, "a.tsx");
  const text = screenText(
    { path: "a.tsx", revision: "r1", source, model },
    { operations: ["set"], code: [], imports: [] },
    ["a.tsx"],
  );
  expect(text).toContain("  n1 Text :3 [scope: template]\n");
  expect(text).toContain("  n2 Text :3 [locked: Spread props]\n");
});

it("tells what style sheets give a layer under a condition only", () => {
  const source = `export default () => <main><div className="md:p-8" /></main>;`;
  const { wire: model } = inspect(source, "a.tsx");
  const text = screenText(
    { path: "a.tsx", revision: "r1", source, model },
    { operations: ["set"], code: [], imports: [] },
    ["a.tsx"],
    undefined,
    { h1: { padding: ["32px from 768px up, by md:p-8"] } },
  );
  expect(text).toContain("h0 main :1\n");
  expect(text).toContain(
    "  h1 div :1 [conditional: padding 32px from 768px up, by md:p-8]\n",
  );
});

it("leaves a long file to the tool that reads parts of it", () => {
  const source = `// ${"x".repeat(70_000)}`;
  const text = screenText(
    { path: "a.tsx", revision: "r1", source, model: { layers: [] } as never },
    { operations: ["set"], code: [], imports: [] },
    ["A in a.tsx"],
  );
  expect(text).toContain("You may change A in a.tsx, with design commands.");
  expect(text).toContain("Read it with studio_read");
  expect(text.length).toBeLessThan(400);
});
