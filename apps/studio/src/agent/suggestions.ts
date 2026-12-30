import type { Layer } from "../../../../tooling/catalog";

export type Suggestion = { text: string; glyph: string };

const first: Suggestion = { text: "Add a follow button", glyph: "Button" };
const compact: Suggestion = {
  text: "Make this section more compact",
  glyph: "gap",
};
const stack: Suggestion = {
  text: "Stack these fields below 480px",
  glyph: "Stack",
};
const responsive: Suggestion = {
  text: "Make this responsive below 480px",
  glyph: "frame",
};
const loading: Suggestion = {
  text: "Add a loading state",
  glyph: "Progress",
};
const byName: Record<string, Suggestion[]> = {
  Text: [
    { text: "Make this text shorter and clearer", glyph: "Text" },
    {
      text: "Turn this into a heading with a subtitle",
      glyph: "SectionHeading",
    },
  ],
  Button: [
    { text: "Show a loading state while this works", glyph: "Progress" },
    { text: "Ask before doing this in a dialog", glyph: "Dialog" },
  ],
  Image: [
    { text: "Show a placeholder until this image loads", glyph: "Skeleton" },
  ],
  FormField: [
    { text: "Check what is typed here and explain mistakes", glyph: "alert" },
  ],
  Table: [
    { text: "Show an empty state when there are no rows", glyph: "Table" },
    { text: "Turn the rows into cards below 480px", glyph: "Stack" },
  ],
  Dialog: [{ text: "Add a form to this dialog", glyph: "Form" }],
};
const lined = new Set(["Grid", "SectionLayout", "SplitLayout"]);

/** Requests that make sense for what is selected, the most specific ones first. */
export function suggestionsFor(selected: readonly Layer[]): Suggestion[] {
  const layer = selected.at(-1);
  if (!layer) return [first, compact, stack];
  if (selected.length > 1)
    return [
      { text: "Align these and give them the same spacing", glyph: "gap" },
      { text: "Turn these into one reusable component", glyph: "Box" },
      compact,
    ];
  const row = layer.fields.some(
    (f) => f.name === "direction" && f.value === "row",
  );
  if (row || lined.has(layer.name)) return [stack, compact, loading];
  if (layer.container && !byName[layer.name])
    return [compact, responsive, loading, first];
  return [...(byName[layer.name] ?? []), first, compact].slice(0, 3);
}

/** Requests with a short name, for the box on the canvas. */
export const quickActions: (Suggestion & { name: string })[] = [
  { name: "compact", ...compact },
  { name: "responsive", ...responsive },
  { name: "loading", ...loading },
  { name: "tidy", text: "Tidy this", glyph: "tidy" },
  { name: "polish", text: "Polish this", glyph: "agent" },
  {
    name: "text",
    text: "Make the text here shorter and clearer",
    glyph: "Text",
  },
  {
    name: "access",
    text: "Check the names and labels here for screen readers, and fix what is missing",
    glyph: "eye",
  },
  { name: "explain", text: "Explain what this does", glyph: "chats" },
];
/** The actions that a text such as `/com` can mean, or nothing if it is no action. */
export function actionsFor(text: string) {
  const [, word] = /^\/(\w*)$/.exec(text.trim()) ?? [];
  if (word === undefined) return undefined;
  return quickActions.filter((a) => a.name.startsWith(word.toLowerCase()));
}
