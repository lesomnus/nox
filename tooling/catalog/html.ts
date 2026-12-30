import {
  choice,
  count,
  flag,
  length,
  pixels,
  ratio,
  text,
  type PropField,
} from "./fields";

/** One length that cannot be `auto`, unlike a size. */
const plain = { ...length, values: 1 } as const;
const signed = { ...length, signed: true } as const;
const margin = { ...signed, keywords: ["auto"], values: 1 } as const;
const size = {
  ...length,
  keywords: ["auto", "fit-content", "max-content", "min-content"],
} as const;
const color = { kind: "color", css: true } as const;
const places = [
  "start",
  "center",
  "end",
  "flex-start",
  "flex-end",
  "baseline",
] as const;

/** What can be edited of a static `style` object. Numbers are pixels, as in React. */
export const styleFields = {
  display: choice(
    "block",
    "flex",
    "grid",
    "inline",
    "inline-block",
    "inline-flex",
    "none",
  ),
  flexDirection: choice("row", "column", "row-reverse", "column-reverse"),
  flexWrap: choice("nowrap", "wrap"),
  alignItems: choice("stretch", ...places),
  justifyContent: choice(
    ...places.slice(0, -1),
    "space-between",
    "space-around",
    "space-evenly",
  ),
  justifyItems: choice("stretch", ...places),
  gridTemplateColumns: text,
  gap: { ...length, values: 2 },
  rowGap: plain,
  columnGap: plain,
  width: size,
  height: size,
  minWidth: length,
  maxWidth: length,
  minHeight: length,
  maxHeight: length,
  flexGrow: ratio,
  flexShrink: ratio,
  alignSelf: choice("auto", "stretch", ...places),
  justifySelf: choice("auto", "stretch", ...places),
  padding: { ...length, values: 4 },
  paddingTop: plain,
  paddingRight: plain,
  paddingBottom: plain,
  paddingLeft: plain,
  margin: { ...margin, values: 4 },
  marginTop: margin,
  marginRight: margin,
  marginBottom: margin,
  marginLeft: margin,
  position: choice("static", "relative", "absolute", "fixed", "sticky"),
  top: signed,
  right: signed,
  bottom: signed,
  left: signed,
  zIndex: { ...ratio, signed: true },
  overflow: choice("visible", "hidden", "clip", "auto", "scroll"),
  color,
  background: { ...color, syntax: "background" },
  backgroundColor: color,
  border: { ...color, syntax: "border" },
  borderTop: { ...color, syntax: "border" },
  borderRight: { ...color, syntax: "border" },
  borderBottom: { ...color, syntax: "border" },
  borderLeft: { ...color, syntax: "border" },
  borderWidth: { ...length, values: 4 },
  borderStyle: choice("none", "solid", "dashed", "dotted", "double"),
  borderColor: color,
  borderRadius: { ...length, values: 4 },
  borderTopLeftRadius: plain,
  borderTopRightRadius: plain,
  borderBottomRightRadius: plain,
  borderBottomLeftRadius: plain,
  borderCollapse: choice("separate", "collapse"),
  boxShadow: text,
  opacity: { ...ratio, limits: { min: 0, max: 1 } },
  fontSize: plain,
  fontWeight: { ...ratio, keywords: ["normal", "bold"] },
  lineHeight: { ...ratio, css: true },
  letterSpacing: signed,
  textAlign: choice("start", "center", "end", "left", "right", "justify"),
} as const satisfies Record<string, PropField>;

/** How any element can look besides its own properties. The primitives of Nox take it as well. */
export const styled = {
  className: text,
  style: { kind: "style", fields: styleFields },
} as const satisfies Record<string, PropField>;

/** Attributes that every element has. */
const common = {
  className: text,
  id: text,
  title: text,
  "aria-label": text,
  hidden: flag,
  "data-nox-name": text,
  style: { kind: "style", fields: styleFields },
} as const satisfies Record<string, PropField>;

export type HtmlInfo = {
  /** Whether other elements can be put into it. */
  container: boolean;
  /** Whether a literal between the tags is edited as `content`. */
  text: boolean;
  /** Its content categories. Without any, it belongs only where `holds` names it. */
  is: readonly Category[];
  /** The categories and the tags that it takes as children. */
  holds: readonly string[];
  /** Those with the same word can stand in for each other. */
  swap?: string;
  /** Takes input, so it cannot contain another one that does. */
  interactive?: boolean;
  /** It has nothing to edit. */
  still?: boolean;
  /** JSX that an `insert` of the tag writes. Without it, the tag cannot be inserted. */
  template?: string;
  props: Readonly<Record<string, PropField>>;
};
type Category = "flow" | "phrasing";
type Tag = Omit<HtmlInfo, "props"> & { own?: Record<string, PropField> };
const flow = { is: ["flow"], holds: ["flow"] } as const;
const phrasing = { is: ["flow", "phrasing"], holds: ["phrasing"] } as const;
const box = { container: true, text: true, ...flow };
const words = { container: false, text: true };
const single = {
  ...{ container: false, text: false },
  ...{ is: phrasing.is, holds: [] },
};
const control = { ...single, interactive: true };
/** Belongs to the element that names it, such as an item to its list. */
const part = { ...box, is: [] };
const structure = { container: true, text: false };
const field = {
  name: text,
  value: text,
  defaultValue: text,
  placeholder: text,
  disabled: flag,
  required: flag,
  readOnly: flag,
};
const cell = { colSpan: count, rowSpan: count };
const all = (names: string, tag: Tag) =>
  names.split(" ").map((name) => [name, tag] as const);

const cells = (tag: string, texts: readonly string[]) =>
  `<tr>${texts.map((text) => `<${tag}>${text}</${tag}>`).join("")}</tr>`;
/** What a new element holds, where an empty one would show nothing. Never code. */
const templates: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    "div section article aside header footer main nav thead tbody tfoot tr br hr"
      .split(" ")
      .map((name) => [name, `<${name} />`]),
  ),
  ...Object.fromEntries(
    ["h1", "h2", "h3", "h4", "h5", "h6"].map((name) => [
      name,
      `<${name}>Heading</${name}>`,
    ]),
  ),
  p: "<p>Text</p>",
  span: "<span>Text</span>",
  a: '<a href="#">Link</a>',
  ul: "<ul><li>One</li><li>Two</li><li>Three</li></ul>",
  ol: "<ol><li>One</li><li>Two</li><li>Three</li></ol>",
  li: "<li>Item</li>",
  img: '<img alt="" width={96} height={96} />',
  button: '<button type="button">Button</button>',
  input: '<input aria-label="Label" />',
  label: "<label>Label</label>",
  table: `<table><thead>${cells("th", ["Name", "Owner", "Status"])}</thead><tbody>${[
    ["Atlas", "Lin Park", "Active"],
    ["Beacon", "Noor Aziz", "Active"],
    ["Cinder", "Sam Rivera", "Archived"],
  ]
    .map((texts) => cells("td", texts))
    .join("")}</tbody></table>`,
  caption: "<caption>Records</caption>",
  th: "<th>Name</th>",
  td: "<td>Value</td>",
};

/** The elements of HTML that a designer arranges. Others stay part of the code around them. */
export const tags: Readonly<Record<string, Tag>> = Object.fromEntries([
  ...all("div section article main aside header footer nav", {
    ...box,
    swap: "section",
  }),
  ...all("address blockquote figure", box),
  ["fieldset", { ...box, holds: ["legend", "flow"] }],
  ["details", { ...box, holds: ["summary", "flow"] }],
  ["figcaption", part],
  ...all("ul ol", { ...box, holds: ["li"], swap: "list" }),
  ["li", part],
  ["dl", { ...box, holds: ["dt", "dd", "div"] }],
  ...all("dt dd", { ...part, swap: "term" }),
  ...all("p h1 h2 h3 h4 h5 h6", {
    ...words,
    ...{ is: flow.is, holds: phrasing.holds, swap: "text" },
  }),
  ["pre", { ...words, is: flow.is, holds: phrasing.holds }],
  ...all("span strong em b i u s small mark code", {
    ...words,
    ...phrasing,
    swap: "text",
  }),
  ...all("legend summary", { ...words, is: [], holds: phrasing.holds }),
  ["caption", { ...words, is: [], holds: flow.holds }],
  ["form", { ...box, own: { action: text, name: text } }],
  [
    "a",
    {
      ...{ ...box, is: phrasing.is, interactive: true },
      own: { href: text, target: choice("_self", "_blank"), rel: text },
    },
  ],
  [
    "button",
    {
      ...{ ...box, ...phrasing, interactive: true },
      own: {
        type: choice("button", "submit", "reset"),
        name: text,
        value: text,
        disabled: flag,
      },
    },
  ],
  ["label", { ...box, ...phrasing, own: { htmlFor: text } }],
  [
    "img",
    {
      ...single,
      own: {
        src: text,
        alt: text,
        width: pixels,
        height: pixels,
        loading: choice("eager", "lazy"),
      },
    },
  ],
  [
    "input",
    {
      ...control,
      own: {
        type: choice(
          "text",
          "email",
          "password",
          "number",
          "search",
          "tel",
          "url",
          "date",
          "time",
          "checkbox",
          "radio",
          "range",
          "color",
          "file",
          "hidden",
          "submit",
        ),
        ...field,
        defaultChecked: flag,
      },
    },
  ],
  ["textarea", { ...control, own: { ...field, rows: count } }],
  ["select", { ...control, own: { name: text, disabled: flag } }],
  ["hr", { ...single, is: flow.is }],
  ["br", { ...single, still: true }],
  [
    "svg",
    {
      ...single,
      own: {
        width: length,
        height: length,
        viewBox: text,
        fill: { ...color, keywords: ["none"] },
        stroke: { ...color, keywords: ["none"] },
        strokeWidth: ratio,
      },
    },
  ],
  [
    "table",
    {
      ...{ ...structure, is: flow.is },
      holds: ["caption", "thead", "tbody", "tfoot"],
    },
  ],
  ...all("thead tbody tfoot", {
    ...{ ...structure, is: [], holds: ["tr"], swap: "rows" },
  }),
  ["tr", { ...structure, is: [], holds: ["th", "td"] }],
  ...all("th td", { ...part, own: cell, swap: "cell" }),
]);

const infos = new Map(
  Object.entries(tags).map(([name, { own, ...tag }]) => [
    name,
    {
      ...tag,
      ...(templates[name] && { template: templates[name] }),
      props: tag.still ? {} : { ...own, ...common },
    } satisfies HtmlInfo,
  ]),
);
export const htmlInfo = (tag: string): HtmlInfo | undefined => infos.get(tag);
/** The tags that can be inserted, in the order a person looks for them. */
export const insertable: string[] = Object.keys(templates);
/** The tags that can stand in for one, which is not among them. */
export function swapsOf(name: string) {
  const swap = htmlInfo(name)?.swap;
  return [...infos.keys()].filter(
    (other) => swap && other !== name && infos.get(other)!.swap === swap,
  );
}

const several = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`
    : names[0];
/**
 * Why HTML does not allow a tag directly inside another, or undefined. A component of Nox goes
 * wherever content does. What any other component shows is unknown, so it can be anywhere.
 */
export function contentProblem(
  child: string,
  parent: string,
  nox: boolean,
  /** What a person calls the child. */
  title = child,
) {
  const inner = htmlInfo(child);
  const outer = htmlInfo(parent);
  if (!inner && !nox) return;
  if (!outer && (!inner || inner.is.length || !parent)) return;
  if (outer) {
    const wanted: readonly string[] = inner
      ? [child, ...inner.is]
      : ["flow", "phrasing"];
    if (wanted.some((c) => outer.holds.includes(c))) return;
  }
  if (inner && !inner.is.length) {
    const homes = [...infos].filter(([, tag]) => tag.holds.includes(child));
    return `${title} belongs directly inside ${several(homes.map(([name]) => name))}.`;
  }
  const { holds } = outer!;
  if (!holds.length) return `${parent} holds nothing else.`;
  return holds.includes("phrasing")
    ? `${parent} holds only text and what goes on a line of text, and ${title} is a block.`
    : `${parent} holds only ${several(holds)}.`;
}

const listed = (props: Readonly<Record<string, PropField>>) =>
  Object.entries(props).map(([name, spec]) => ({ name, ...spec }));
/** For the engine that cannot run TypeScript. */
export const htmlData = () => ({
  common: listed(common),
  tags: Object.entries(tags).map(([name, { own, ...tag }]) => ({
    name,
    ...tag,
    ...(templates[name] && { template: templates[name] }),
    fields: listed(own ?? {}),
  })),
});
