import { appendFileSync } from "node:fs";
import { format } from "prettier";
import { afterAll, describe, expect, it } from "vitest";
import {
  components,
  palette,
  type ComponentName,
  type PropField,
  type Value,
} from "../../../../tooling/catalog";
import { applyBatch } from "./commands";
import { problems } from "./compiler";
import { dump, moreSettings, writeDump } from "./conformance";
import { EditError } from "./error";
import { screens, sourceOf, types } from "./extract-cases";
import type { Format } from "./style";
import { inspect } from "./tsx";

const nox = `import { forwardRef, memo, useState, type FC, type Ref } from "react";\nimport { Button, Stack, Text } from "@lesomnus/nox";\n`;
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
/** The same for ways that need more than one more name. */
const others: Record<string, string> = {
  "props as a whole": `export function Card(props: { note: string }) ${body}`,
  "props as a whole with a type": `type Props = { note: string };
export const Card = (props: Props) => ${body};`,
  "props as a whole with a type of several": `interface Props { note: string }
export function Card(props: Props) ${body}
export function Other({ note }: Props) {
  return <b>{note}</b>;
}`,
  "props as a whole with much in them": `export function Card(allOfTheProps: { note: string; description?: string }) ${body}`,
  "props as a whole with a long text": `export function Card(allOfTheProps: { note: string }) ${body.replaceAll("Hello", "The first text of a card that says a bit more than others").replace("One\n", "One of the lines that has more to say than another one\n").replace("Go &amp; see", "All of what there is to say about a line")}`,
  "a type of several": `interface Props { note: string }
export function Card({ note }: Props) ${body}
export const Other = ({ note }: Props) => <b>{note}</b>;`,
  "a type of several and lines": `interface Props { note: string; description?: string; isAvailable?: boolean; tone?: 1 }
export function Card({ note, description = "A longer text", isAvailable, tone }: Props) ${body}
export const Other = ({ note }: Props) => <b>{note}</b>;`,
  "types that are joined": `type Base = { note: string };
export function Card({ note }: Base & { size?: number }) ${body}
export const Other = ({ note }: Base) => <b>{note}</b>;`,
  "a type that joins others": `type Base = { note: string };
type Props = Base & { size?: number };
export function Card({ note }: Props) ${body}
export const Other = ({ note }: Base) => <b>{note}</b>;`,
  "a type that joins names": `type Base = { note: string };
type More = { more?: string };
type Props = Base & More;
export function Card({ note }: Props) ${body}
export const Other = ({ note }: Base & More) => <b>{note}</b>;`,
  "an interface with more": `interface Base { note: string }
interface Props extends Base { size?: number }
export function Card({ note }: Props) ${body}`,
  "a memo": `export const Card = memo(function Card({ note }: { note: string }) ${body});`,
  "a memo of an arrow": `export const Card = memo(({ note }: { note: string }) => ${body});`,
  "a memo of an arrow with an element": `export const Card = memo(({ note }: { note: string }) => <main><p id="line" tabIndex={-1} title="Go">One</p><Text id="text" weight="bold">Hello</Text><Button id="button" variant="solid" disabled>Go</Button><Stack id="one"><Text>Only</Text></Stack><Stack id="several"><b>a</b><b>b</b></Stack><b id="mixed">{1}<i>x</i> and</b></main>);`,
  "a memo of nothing": `export const Card = memo(() => ${body});`,
  "a memo with a type": `interface Props { note: string }
export default memo<Props>(function Card({ note }) ${body});`,
  "a memo of a component": `function Card() ${body}
export default memo(Card);`,
  "a ref": `interface Props { note: string }
export const Card = forwardRef<HTMLDivElement, Props>(({ note }, ref) => ${body});`,
  "a ref for a function": `type Props = { note: string; description?: string; isAvailable?: boolean };
export const Card = forwardRef(function Card({ note, description }: Props, ref: Ref<HTMLDivElement>) ${body});`,
  "a ref in a memo": `type Props = { note: string };
export const Card = memo(forwardRef<HTMLDivElement, Props>((props, ref) => ${body}));`,
  "a ref with much": `interface Props { note: string; description?: string; isAvailable?: boolean; tone?: 1 }
export const Card = forwardRef<HTMLDivElement, Props>(({ note, description, isAvailable, tone }, reference) => ${body});`,
  "a type next to the name": `interface Props { note: string }
export const Card: FC<Props> = ({ note }) => ${body};`,
  "a type next to the name of nothing": `interface Props { note: string }
export const Card: FC<Props> = () => ${body};`,
  "what it has itself": `export function Card({ note }: { note: string }) {
  const [count] = useState(0);
${body
  .slice(2)
  .replace("Only<", "{note}{count}<")
  .replace("First", "First {count}")
  .replace("{1}", "{count}")}`,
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
  { printWidth: 50 },
  ...moreSettings,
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
  ["text", "size", "textSize"],
  ["button", "variant", "look"],
  ["button", "loading", "isLoading"],
  ["button", "disabled", "isDisabled"],
  ["line", "title", "title"],
  ["line", "tabIndex", "order"],
  ["line", "content", "description2"],
  ["text", "children", "children"],
  ["one", "children", "children"],
  ["several", "children", "children"],
  ["mixed", "children", "children"],
] as const;
function expose(
  text: string,
  id: string,
  name: string,
  as: string,
  f = {},
  about = "",
) {
  const commands = [{ type: "expose" as const, ...find(text, id), name, as }];
  const options = { format: f };
  dump({ name: `${about} ${id} ${name}`, source: text, options, commands });
  return applyBatch(text, commands, options).source;
}
afterAll(writeDump);

describe("a value of an element that becomes a property", () => {
  it.each(Object.entries({ ...heads, ...others }))(
    "compiles and is formatted with %s",
    async (title, head) => {
      const files: Record<string, string> = {};
      for (const [index, format] of settings.entries()) {
        const text = await pretty(`${nox}\n${head}\n`, format);
        for (const [id, name, as] of targets) {
          const next = expose(text, id, name, as, format, `${title} ${index}`);
          if (process.env.LOG)
            appendFileSync(
              process.env.LOG,
              `\n### ${head.split("{")[0]} ${id} ${name} ${index}\n${next}`,
            );
          expect
            .soft(next, `${id} ${name} ${index}`)
            .toBe(await pretty(next, format));
          if (!index) files[`${id}-${name}.tsx`] = next;
        }
      }
      expect(problems(files)).toEqual([]);
    },
    60_000 * (1 + moreSettings.length),
  );

  it("compiles for anything on a screen", async () => {
    const files: Record<string, string> = { "far-types.tsx": types };
    const wrong: string[] = [];
    let made = 0;
    for (const [index, [name, screen]] of Object.entries(screens).entries()) {
      const own = settings[index % settings.length];
      const source = await pretty(sourceOf(screen), own);
      const { layers } = inspect(source).model;
      for (const [nth, { id, scope, fields }] of layers.entries()) {
        const isSet = (f: (typeof fields)[number]) =>
          f.value !== undefined || f.locked !== undefined;
        // Every property that is not set would take minutes. One of each layer is enough here.
        const unset = fields.filter((f) => !isSet(f));
        const one = unset[nth % unset.length];
        const some = fields.filter((f) => isSet(f) || f === one);
        for (const field of ["children", ...some.map((f) => f.name)]) {
          const as = field === "children" ? field : "given";
          const commands = [
            { type: "expose" as const, id, scope, name: field, as },
          ];
          const options = { format: own, file: "screen.tsx" };
          const key = `${name} ${id} ${field}`.replace(/\W+/g, "-");
          dump({ name: key, source, options, commands });
          let next: string;
          try {
            next = applyBatch(source, commands, options).source;
          } catch (e) {
            if (!(e instanceof EditError)) throw e;
            continue;
          }
          made++;
          files[`${key}.tsx`] = next;
          // Nothing lays out a call with a cast in it.
          if (
            !next.includes(" as never)") &&
            (await pretty(next, own)) !== next
          )
            wrong.push(`${key} is not pretty\n${next}`);
        }
      }
    }
    wrong.push(...problems(files, 0, true));
    if (process.env.LOG)
      appendFileSync(process.env.LOG, wrong.join("\n======\n"));
    expect(made).toBeGreaterThan(300);
    expect(wrong.map((w) => w.split("\n")[0])).toEqual([]);
  }, 240_000);

  it("compiles for every property of Nox", () => {
    const files: Record<string, string> = {};
    const refused = new Set<string>();
    const unsaid = new Set<string>();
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
          // The same for one that nobody has set.
          if (spec.required) continue;
          const bare = applyBatch(text, [{ type: "unset", id, name }]).source;
          try {
            add(bare, id, name, "unsaid");
          } catch {
            unsaid.add(`${layer.name}.${name}`);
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
    expect(Object.keys(files).length).toBeGreaterThan(600);
    expect([...unsaid].sort()).toEqual([...refused].sort());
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
      "LinkButton.plain",
      "Section.disabled",
    ]);
    expect(problems(files)).toEqual([]);
  }, 120_000);
});
