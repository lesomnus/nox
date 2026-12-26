import { useEffect, useRef, useState } from "react";
import type { Mention } from "../client";
import { Glyph } from "../icons";
import { getSession, getState, nameOf, nameOfLayer } from "../state/store";

type Option = {
  key: string;
  name: string;
  detail: string;
  icon: string;
  mention: Mention;
};
const SHOWN = 8;

/** The word after an `@` right before the cursor, and where it starts. */
export function mentionAt(text: string, cursor: number) {
  const found = /(?:^|[\s(])@([\p{L}\p{N}_./-]*)$/u.exec(text.slice(0, cursor));
  return found && { query: found[1], start: cursor - found[1].length - 1 };
}

const matches = (query: string, ...texts: string[]) =>
  texts.some((t) => t.toLowerCase().includes(query.toLowerCase()));

/** Layers of the screen, and the files of the workspace. */
function optionsFor(query: string, files: string[]): Option[] {
  const { layers, file } = getState().model;
  const found: (Option & { rank: number })[] = [];
  for (const layer of layers) {
    const content = layer.fields.find((f) => f.name === "content")?.value;
    const name = nameOfLayer(layer);
    const detail = content ? `“${content}”` : `line ${layer.line}`;
    if (!matches(query, name, layer.name, String(content ?? ""))) continue;
    // What somebody named comes first, then the kinds, and then what a text says.
    const starts = name.toLowerCase().startsWith(query.toLowerCase());
    const rank = !matches(query, name)
      ? matches(query, layer.name)
        ? 2
        : 3
      : starts && name !== layer.name
        ? 0
        : 1;
    found.push({
      rank: query ? rank : 0,
      key: layer.id,
      name,
      detail,
      icon: layer.name,
      mention: { kind: "layer", path: file, node: layer.id, name },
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
