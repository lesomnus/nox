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

const signed = { ...length, signed: true } as const;
const margin = { ...signed, keywords: ["auto"] } as const;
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
  gridTemplateColumns: text,
  gap: { ...length, values: 2 },
  width: size,
  height: size,
  minWidth: length,
  maxWidth: length,
  minHeight: length,
  maxHeight: length,
  flexGrow: ratio,
  flexShrink: ratio,
  padding: { ...length, values: 4 },
  paddingTop: length,
  paddingRight: length,
  paddingBottom: length,
  paddingLeft: length,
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
  borderRadius: { ...length, values: 4 },
  boxShadow: text,
  opacity: ratio,
  fontSize: length,
  fontWeight: { ...ratio, keywords: ["normal", "bold"] },
  lineHeight: { ...ratio, css: true },
  letterSpacing: signed,
  textAlign: choice("start", "center", "end", "left", "right", "justify"),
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
  props: Readonly<Record<string, PropField>>;
};
type Tag = Omit<HtmlInfo, "props"> & { own?: Record<string, PropField> };
const box = { container: true, text: true };
const words = { container: false, text: true };
const single = { container: false, text: false };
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

/** The elements of HTML that a designer arranges. Others stay part of the code around them. */
export const tags: Readonly<Record<string, Tag>> = Object.fromEntries([
  ...all(
    "div section main article aside header footer nav figure figcaption address blockquote ul ol li dl dt dd fieldset details",
    box,
  ),
  ...all(
    "p h1 h2 h3 h4 h5 h6 span strong b em i u s small mark code pre legend summary caption",
    words,
  ),
  ["form", { ...box, own: { action: text, name: text } }],
  [
    "a",
    {
      ...box,
      own: { href: text, target: choice("_self", "_blank"), rel: text },
    },
  ],
  [
    "button",
    {
      ...box,
      own: {
        type: choice("button", "submit", "reset"),
        name: text,
        value: text,
        disabled: flag,
      },
    },
  ],
  ["label", { ...box, own: { htmlFor: text } }],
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
      ...single,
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
  ["textarea", { ...single, own: { ...field, rows: count } }],
  ["select", { ...single, own: { name: text, disabled: flag } }],
  ["hr", single],
  ["table", single],
  ["thead", single],
  ["tbody", single],
  ["tfoot", single],
  ["tr", single],
  ["th", { ...box, own: cell }],
  ["td", { ...box, own: cell }],
]);

const infos = new Map(
  Object.entries(tags).map(([name, { container, text, own }]) => [
    name,
    { container, text, props: { ...own, ...common } } satisfies HtmlInfo,
  ]),
);
export const htmlInfo = (tag: string): HtmlInfo | undefined => infos.get(tag);

const listed = (props: Readonly<Record<string, PropField>>) =>
  Object.entries(props).map(([name, spec]) => ({ name, ...spec }));
/** For the engine that cannot run TypeScript. */
export const htmlData = () => ({
  common: listed(common),
  tags: Object.entries(tags).map(([name, { container, text, own }]) => ({
    name,
    container,
    text,
    fields: listed(own ?? {}),
  })),
});
