import { format } from "prettier";
import { describe, expect, it } from "vitest";
import {
  components,
  palette,
  type ComponentName,
  type PropField,
  type Value,
} from "../../../../tooling/catalog";
import { applyBatch } from "./commands";
import { problems } from "./compiler";
import type { Format } from "./style";
import { inspect } from "./tsx";

const nox = `import { Button, Stack, Text } from "@lesomnus/nox";\n`;
const body = `{
  return (
    <Stack gap={8}>
      <Text id="text" weight="bold">
        Hello
      </Text>
      <Button id="button" variant="solid" disabled>
        Go
      </Button>
      <p id="line" tabIndex={-1} title="Go &amp; see">
        One
      </p>
      <Stack id="one">
        <Text>Only</Text>
      </Stack>
      <Stack id="several" padding={4}>
        <Text>First</Text>
        <Button>Second</Button>
      </Stack>
      <Text id="mixed">
        {1}
        <b>Bold</b> and
      </Text>
    </Stack>
  );
}`;
/** Components that take their properties in different ways. */
const heads: Record<string, string> = {
  nothing: `export function Card() ${body}`,
  "an arrow without anything": `export const Card = () => ${body};`,
  "a type in its place": `export default function Card({ note }: { note: string }) ${body}\nexport const used = <Card note="" />;`,
  "a default and more": `export const Card = ({ note = "", size = 1 }: { note?: string; size?: number }) => ${body};`,
  "lines of their own": `function Card({
  note,
  description = "A longer text for this",
}: {
  note: string;
  /** What it says. */
  description?: string;
}) ${body}
export const used = <Card note="" />;`,
  "the rest": `export function Card({ note, ...others }: { note: string; lang?: string }) ${body}`,
  "an interface": `interface Props {
  note: string; // Mine
}
export function Card({ note }: Props) ${body}`,
  "an empty interface": `interface Props {}
export function Card({}: Props) ${body}`,
  "a type": `type Props = { note: string };
export function Card({ note }: Props) ${body}`,
  "a type that has no room": `type Props = { note: string; description: string; more?: boolean; as?: 1 };
export const Card = ({ note, description, more, as: tag, ...others }: Props) => ${body};`,
};
const settings: Format[] = [
  {},
  {
    semi: false,
    singleQuote: true,
    trailingComma: "none",
    bracketSpacing: false,
    useTabs: true,
  },
  { tabWidth: 4, printWidth: 100 },
];
const pretty = (text: string, settings: Format = {}) =>
  format(text, { parser: "typescript", ...settings });
function find(text: string, id: string) {
  const at = text.search(new RegExp(`id=["']${id}["']`));
  const { layers } = inspect(text).model;
  const layer = layers.filter((l) => l.start < at && at < l.end).at(-1)!;
  return { id: layer.id, scope: layer.scope };
}
const targets = [
  ["text", "content", "label"],
  ["text", "weight", "weight"],
  ["button", "variant", "look"],
  ["button", "disabled", "isDisabled"],
  ["line", "title", "title"],
  ["line", "tabIndex", "order"],
  ["line", "content", "description2"],
  ["text", "children", "children"],
  ["one", "children", "children"],
  ["several", "children", "children"],
  ["mixed", "children", "children"],
] as const;
const expose = (text: string, id: string, name: string, as: string, f = {}) =>
  applyBatch(text, [{ type: "expose", ...find(text, id), name, as }], {
    format: f,
  }).source;

describe("a value of an element that becomes a property", () => {
  it.each(Object.entries(heads))(
    "compiles and is formatted with %s",
    async (_, head) => {
      const files: Record<string, string> = {};
      for (const [index, format] of settings.entries()) {
        const text = await pretty(`${nox}\n${head}\n`, format);
        for (const [id, name, as] of targets) {
          const next = expose(text, id, name, as, format);
          expect(next, `${id} ${name} ${index}`).toBe(
            await pretty(next, format),
          );
          if (!index) files[`${id}-${name}.tsx`] = next;
        }
      }
      expect(problems(files)).toEqual([]);
    },
    60_000,
  );

  it("compiles for every property of Nox", () => {
    const files: Record<string, string> = {};
    const refused = new Set<string>();
    const done = new Set<string>();
    const add = (text: string, id: string, name: string, as: string) => {
      const next = applyBatch(text, [{ type: "expose", id, name, as }]).source;
      files[`part-${Object.keys(files).length}.tsx`] = next;
    };
    const valueOf = (spec: PropField): Value | undefined =>
      spec.kind === "choice"
        ? spec.options[0]
        : spec.kind === "number"
          ? (spec.min ?? 1)
          : spec.kind === "boolean"
            ? true
            : spec.kind === "text" && !("css" in spec)
              ? "12px"
              : undefined;
    for (const { snippet, component } of palette) {
      const jsx = snippet(...([component].flat() as [string]));
      const names = new Set(
        [...jsx.matchAll(/<([A-Z]\w*)/g)].map(([, name]) => name),
      );
      const text = `${names.size ? `import { ${[...names].join(", ")} } from "@lesomnus/nox";\n` : ""}export function Card() {
  return <main>${jsx}</main>;
}
`;
      for (const layer of inspect(text).model.layers) {
        if (layer.html || done.has(layer.name)) continue;
        done.add(layer.name);
        const { props } = components[layer.name as ComponentName];
        for (const [name, spec] of Object.entries(props)) {
          const value = valueOf(spec);
          if (value === undefined) continue;
          const { id } = layer;
          const set = applyBatch(text, [{ type: "set", id, name, value }]);
          try {
            add(set.source, id, name, "exposed");
          } catch {
            refused.add(`${layer.name}.${name}`);
          }
        }
        if (layer.container && jsx.includes("</"))
          try {
            add(text, layer.id, "children", "children");
          } catch {
            // It has nothing inside.
          }
      }
    }
    expect(Object.keys(files).length).toBeGreaterThan(300);
    expect(
      [...refused].filter((name) => !name.endsWith(".data-nox-name")).sort(),
    ).toEqual([
      "DatePicker.defaultValue",
      "DatePicker.value",
      "Form.action",
      "Form.disabled",
      "Form.method",
      "LinkButton.detail",
      "LinkButton.inactive",
      "Section.disabled",
    ]);
    expect(problems(files)).toEqual([]);
  }, 120_000);
});
