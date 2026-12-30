import { format } from "prettier";
import type { random } from "./conformance";
import type { Format } from "./style";

/** Random screens for the tests that let Prettier judge an edit. */

// An edit of formatted source leaves formatted source. Prettier is the judge.
export const pretty = (source: string, settings: Format) =>
  format(source, { parser: "typescript", ...settings });
/** Prettier can change its own output again, which is no fault of an edit. */
export async function stable(source: string, settings: Format) {
  let text = await pretty(source, settings);
  for (let i = 0; i < 5; i++) {
    const next = await pretty(text, settings);
    if (next === text) return text;
    text = next;
  }
}

export type Random = ReturnType<typeof random>;

const words =
  "a gap between two lines of text that people read, 한국어 도 있고 &amp; more words".split(
    " ",
  );
const attributes: Record<string, readonly string[]> = {
  Stack: [
    "gap={8}",
    'gap="md"',
    'direction="row"',
    'align="center"',
    'justify="space-between"',
    "padding={16}",
    'width="fill"',
    'background="linear-gradient(90deg, red, blue)"',
    "below={{ width: 480, direction: 'column' }}",
    "below={[{ width: 480, gap: 4 }, { width: 320, gap: 2 }]}",
    "onClick={() => { go(1); }}",
    'onClick={() => window.location.assign("/orders/of/this/month")}',
    "onFocus={() => setTheNameOfTheStateThatIsLong((value) => !value)}",
    "onBlur={(event) => handlers.leave(event.target, open, 12)}",
    "style={{ color: 'red' }}",
    "data={{ 'a-b': 1, c: { d: 2 } }}",
    "render={(item) => item.name}",
  ],
  Text: ['variant="muted"', 'color="primary"', "lines={2}", 'title="It\'s"'],
  Grid: [
    "columns={2}",
    'columns={["1fr", "2fr"]}',
    "gap={8}",
    'rows="auto 1fr"',
    'aria-label="Records of every month"',
  ],
  div: [
    "style={{ color: 'red' }}",
    "style={{ '--gap': 4, color: 'red' }}",
    "style={{\n color: 'red', 'padding': 4 }}",
    'className="card"',
  ],
  PageToolbar: [
    'aria-label="Tools for the page"',
    "actions={<Text>One</Text>}",
    'center={<Stack gap={8}><Text variant="muted">Between</Text><Text>Two</Text></Stack>}',
  ],
  SectionHeading: [
    "title={<Text>A title that is quite long for a heading of this size</Text>}",
    "actions={<PageToolbar center={<Text>Inner</Text>} />}",
  ],
  Image: ["alt=\"A 'quoted' name\"", "src={url}", "width={96}"],
};
/** Text with elements and code in it. */
function prose(r: Random) {
  const text = () =>
    Array.from({ length: 1 + r.below(r.pick([2, 14])) }, () =>
      r.pick([...words, "a", ".", ","]),
    ).join(" ");
  return Array.from(
    { length: 2 + r.below(7) },
    () =>
      r.pick([
        text,
        text,
        text,
        () => `<b>${text()}</b>`,
        () => `<a href="/there" title="${text()}">${text()}</a>`,
        () => "<br />",
        () => "{name}",
        () => '{" "}',
        () => `<i>${text()} <b>${text()}</b></i>`,
      ])() + r.pick(["", " ", " ", "\n"]),
  ).join("");
}
export function element(r: Random, depth: number): string {
  const name = depth
    ? r.pick([
        "Stack",
        "Stack",
        "Grid",
        "div",
        "Text",
        "Text",
        "Image",
        "PageToolbar",
        "SectionHeading",
      ])
    : "Stack";
  const attrs = attributes[name].filter(() => !r.below(3));
  const seen = new Set<string>();
  const open = [
    name,
    ...attrs.filter((a) => {
      const key = a.slice(0, a.indexOf("="));
      return !seen.has(key) && seen.add(key);
    }),
  ].join(" ");
  if (name === "Image" || name === "SectionHeading") return `<${open} />`;
  const text = Array.from({ length: 1 + r.below(r.pick([3, 30])) }, () =>
    r.pick(words),
  ).join(" ");
  if (name === "Text")
    return `<${open}>${r.pick([text, text, "{name}", `${text} {name}`, prose(r), prose(r)])}</${name}>`;
  const children = Array.from({ length: depth > 3 ? 0 : r.below(4) }, () => {
    const child = element(r, depth + 1);
    return r.pick([
      child,
      child,
      child,
      `${child}\n\n`,
      `{open && ${child}}`,
      `{items.map((item) => ${child})}`,
      `{open ? ${child} : null}`,
      `{/* note */}${child}`,
    ]);
  });
  return children.length
    ? `<${open}>${children.join("\n")}</${name}>`
    : `<${open} />`;
}
/** Elements around nothing but code, whose lines depend on what is in there. */
export function nested(r: Random, depth: number): string {
  const name = r.pick(["Stack", "Grid", "div", "PageToolbar", "Text"]);
  if (depth > 1 + r.below(3)) {
    const leaf = element(r, 4);
    return leaf.startsWith("<Text")
      ? leaf
      : `<Box background="${r.pick(words)} ${r.pick(["", "linear-gradient(90deg, red, blue)"])}" ${r.pick(attributes.Stack)} />`;
  }
  const child = nested(r, depth + 1);
  const code = r.pick([
    `{open && ${child}}`,
    `{open && ${child}}`,
    `{open ? ${child} : null}`,
    `{items.map((item) => ${child})}`,
    `{list.item ?? ${child}}`,
    child,
  ]);
  const attribute = r.pick(["", "", ` ${r.pick(attributes[name])}`]);
  const beside = r.pick([
    "",
    "",
    "",
    "",
    "{name}",
    "Some text ",
    element(r, 4),
  ]);
  return r.pick([
    `<${name}${attribute}>${code}${beside}</${name}>`,
    `<${name}${attribute}>${beside}${code}</${name}>`,
    `<>${code}</>`,
  ]);
}
/** Lists in lists and names in text, whose braces have no room behind their name after a while. */
export function lists(r: Random, depth: number): string {
  const name = r.pick(["Stack", "Grid", "div", "Text"]);
  if (depth > 2 + r.below(4))
    return r.pick([
      () => "<Text>{order.name}</Text>",
      () => `<Text>{${r.pick(["name", "!open", "12", '"Total"'])}}</Text>`,
      () => `<Text>Total {order.total} ${r.pick(words)}{" "}{name}</Text>`,
      () => `<Text>${prose(r)}</Text>`,
      () => element(r, 4),
    ])();
  const child = lists(r, depth + 1);
  const called = r.pick([
    "orders.map",
    "all.map",
    "user.orders.of.the.month.map",
    "orders?.map",
    "each",
  ]);
  const sign = r.pick([
    "(order)",
    "(order, index)",
    "()",
    "({ id, name })",
    "(order: Order)",
    "async (order)",
  ]);
  const call = `{${called}(${sign} => ${child})}`;
  const code = r.pick([call, call, child]);
  const beside = r.pick(["", "", "", "{name}", "Some text ", element(r, 4)]);
  const attribute = r.pick(["", ` ${r.pick(attributes[name])}`]);
  return r.pick([
    `<${name}${attribute}>${code}${beside}</${name}>`,
    `<${name}${attribute}>${beside}${code}</${name}>`,
    `<>${code}</>`,
  ]);
}
/** The start of a new screen, whose `return` is a line of its own. */
export function blank(r: Random) {
  const name = r.pick(["Stack", "Stack", "Grid", "div"]);
  const open = `${name}${r.pick(["", ' gap="md" padding="lg"', ` ${r.pick(attributes[name])}`])}`;
  return r.pick([`<${open}></${name}>`, `<${open}></${name}>`, `<${open} />`]);
}
export const around = [
  (jsx: string) => `export default () => ${jsx};`,
  (jsx: string) => `export default function Page() { return ${jsx}; }`,
  (jsx: string) => `const page = ${jsx};`,
  (jsx: string) =>
    `export function Page() { const open = true; return ${jsx}; }`,
];
export const imports =
  'import { Stack, Text, Grid, Image, Box, PageToolbar, SectionHeading } from "@lesomnus/nox";\n';
/** The lines from the first that differ to the last. */
export function difference(is: string, wanted: string) {
  const [a, b] = [is, wanted].map((text) => text.split("\n"));
  const start = a.findIndex((line, i) => line !== b[i]);
  let same = 0;
  while (same < Math.min(a.length, b.length) - start) {
    if (a.at(-1 - same) !== b.at(-1 - same)) break;
    same++;
  }
  const part = (lines: string[]) =>
    lines
      .slice(Math.max(0, start - 3), lines.length - Math.max(0, same - 3))
      .join("\n");
  return `is:\n${part(a)}\nPrettier:\n${part(b)}`;
}
