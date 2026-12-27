import { useEffect, useRef, useState } from "react";
import type { Layer } from "../../../../tooling/catalog";
import type { Mention } from "../client";
import { Glyph } from "../icons";
import { labelOf } from "../layers/row";
import { getSession, getState, nameOf, nameOfLayer } from "../state/store";

type Option = {
  key: string;
  /** What stands for it in the text. */
  word: string;
  name: string;
  detail: string;
  icon: string;
  mention: Mention;
};
const SHOWN = 8;
/** So many words after an `@` can belong to it. */
const WORDS = 4;
const LABEL = 40;

/** What stands for something in the text of a request, after the `@`. */
export const wordOf = (mention: Mention) =>
  mention.kind === "file"
    ? nameOf(mention.path)
    : (mention.label ?? mention.name);

/**
 * The words after an `@` right before the cursor, and where they start. What follows one of the
 * `chosen` words is a sentence that goes on.
 */
export function mentionAt(
  text: string,
  cursor: number,
  chosen: readonly string[] = [],
) {
  const before = text.slice(0, cursor);
  const at = [...before.matchAll(/(?:^|[\s(])@/g)].at(-1);
  if (!at) return null;
  const start = at.index + at[0].length - 1;
  const query = before.slice(start + 1);
  const words = query.split(" ");
  if (
    /[^\S ]/.test(query) ||
    words.length > WORDS ||
    (words.length > 1 && words.includes("")) ||
    chosen.some((word) => query.startsWith(word + " "))
  )
    return null;
  return { query, start };
}

/** Whether every word of a query is somewhere in the texts. */
const matches = (query: string, ...texts: string[]) => {
  const all = texts.join("\n").toLowerCase();
  return query
    .toLowerCase()
    .split(" ")
    .every((word) => all.includes(word));
};

/** How well a layer fits, from 0 for the best, or nothing if it does not. */
export function rankOf(query: string, layer: Layer) {
  const label = labelOf(layer).trim();
  const given = nameOfLayer(layer);
  const values = layer.fields.flatMap(({ value }) =>
    typeof value === "string" ? [value] : [],
  );
  const { name: kind } = layer;
  if (!matches(query, given, kind, label, ...values)) return undefined;
  const wanted = query.toLowerCase();
  const starts = (text: string) => text.toLowerCase().startsWith(wanted);
  // What somebody named, and what says just that.
  if ((given !== kind && starts(given)) || label.toLowerCase() === wanted)
    return 0;
  if (matches(query, given, kind)) return matches(query, given) ? 1 : 2;
  if (starts(label)) return 3;
  return matches(query, given, kind, label) ? 4 : 5;
}

/** Layers of the screen, and the files of the workspace. */
function optionsFor(query: string, files: string[]): Option[] {
  const { layers, file } = getState().model;
  const found: (Option & { rank: number })[] = [];
  for (const layer of layers) {
    const rank = rankOf(query, layer);
    if (rank === undefined) continue;
    const name = nameOfLayer(layer);
    const text = labelOf(layer).trim().replace(/\s+/g, " ");
    const label =
      text.length > LABEL ? text.slice(0, LABEL - 1).trimEnd() + "…" : text;
    const mention: Mention = {
      kind: "layer",
      path: file,
      node: layer.id,
      name,
      // A name that somebody gave says more.
      ...(label && name === layer.name && { label }),
    };
    found.push({
      rank: query ? rank : 0,
      key: layer.id,
      word: wordOf(mention),
      name,
      detail: label ? `“${label}”` : `line ${layer.line}`,
      icon: layer.name,
      mention,
    });
  }
  found.sort((a, b) => a.rank - b.rank);
  const folder = (path: string) => path.split("/").slice(0, -1).join("/");
  // A match in the name counts more than one in a directory, and then what is next to this file.
  const rank = (path: string) =>
    (matches(query, nameOf(path)) ? 0 : 2) +
    (folder(path) === folder(file) ? 0 : 1);
  const screens = files
    .filter((path) => path !== file && matches(query, path))
    .sort((a, b) => rank(a) - rank(b))
    .map(
      (path): Option => ({
        key: path,
        word: nameOf(path),
        name: nameOf(path),
        detail: folder(path),
        icon: "code",
        mention: { kind: "file", path, write: false },
      }),
    );
  // Both kinds are there, however many layers there are.
  const some = screens.slice(0, Math.max(3, SHOWN - found.length));
  const shown = found.slice(0, SHOWN - some.length);
  // The very name of a file is worth more than what a text says.
  const at = shown.filter((o) => o.rank < 3).length;
  const exact = (o: Option) =>
    [o.name, o.name.replace(/\.\w+$/, "")].includes(query);
  const first = some.filter(exact);
  const rest = some.filter((o) => !exact(o));
  return [...shown.slice(0, at), ...first, ...shown.slice(at), ...rest];
}

export type MentionList = {
  options: Option[];
  active: number;
  /** Handles the keys of the list. Tells whether it used this one. */
  onKey: (key: string) => boolean;
  close: () => void;
};
/** What can be named with the word at the cursor. */
export function useMentions(
  found: ReturnType<typeof mentionAt>,
  choose: (option: Option) => void,
): MentionList {
  const [files, setFiles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState<number>();
  const asking = !!found;
  useEffect(() => {
    if (!asking) return setClosed(undefined);
    let current = true;
    getSession()
      .client.call("workspace.list", {})
      .then(
        ({ files }) => current && setFiles(files.map((f) => f.path)),
        () => {},
      );
    return () => void (current = false);
  }, [asking]);
  const query = found?.query;
  useEffect(() => setActive(0), [query]);
  const options =
    found && closed !== found.start ? optionsFor(found.query, files) : [];
  const at = Math.min(active, options.length - 1);
  return {
    options,
    active: at,
    close: () => setClosed(found?.start),
    onKey(key) {
      if (!options.length) return false;
      if (key === "ArrowDown") setActive((at + 1) % options.length);
      else if (key === "ArrowUp")
        setActive((at + options.length - 1) % options.length);
      else if (key === "Enter" || key === "Tab") choose(options[at]);
      else if (key === "Escape") setClosed(found?.start);
      else return false;
      return true;
    },
  };
}

export function MentionMenu({
  id,
  list: { options, active },
  choose,
}: {
  id: string;
  list: MentionList;
  choose: (option: Option) => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => row.current?.scrollIntoView({ block: "nearest" }), [active]);
  if (!options.length) return null;
  return (
    <ul
      id={id}
      className="mention-menu"
      role="listbox"
      aria-label="Layers and files"
    >
      {options.map((option, index) => (
        <li
          key={option.key}
          id={`${id}-${index}`}
          ref={index === active ? row : undefined}
          role="option"
          aria-selected={index === active}
          // The text keeps the focus.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => choose(option)}
        >
          <Glyph name={option.icon} size={14} />
          <b>{option.name}</b>
          <span>{option.detail}</span>
        </li>
      ))}
    </ul>
  );
}
