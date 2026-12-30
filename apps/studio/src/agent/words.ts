import { speakerOf } from "../state/speaker";
import type { Permissions, Task } from "../client";

const list = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
    : (items[0] ?? "");
const fileOf = (path: string) => path.split("/").at(-1) ?? path;

/** The kinds of change of a scope, as a designer would say them. */
export function kindsOf({
  operations,
  code,
  imports,
}: Pick<Permissions, "operations" | "code" | "imports">) {
  return [
    ...(operations.length ? ["Change layout and text"] : []),
    ...(code.includes("jsx") ? ["Write custom elements"] : []),
    ...(code.includes("logic") ? ["Add interactive behavior"] : []),
    ...(imports.length
      ? [
          imports.includes("*")
            ? "Add imports from any module"
            : `Add imports from ${list(imports)}`,
        ]
      : []),
  ];
}

/** What a scope has that another does not. */
export function beyond(wanted: Permissions, has: Permissions): Permissions {
  const more = <T>(all: readonly T[], old: readonly T[]) =>
    all.filter((one) => !old.includes(one));
  const parts = ["components", "functions", "jsx"] as const;
  const targets = wanted.targets.flatMap((target) => {
    const known = has.targets.filter((t) => t.document === target.document);
    const isWhole = (t: typeof target) => parts.every((p) => !t[p]?.length);
    if (known.some(isWhole)) return [];
    if (isWhole(target)) return [target];
    const next = { ...target };
    for (const part of parts)
      if (next[part])
        next[part] = more(
          next[part],
          known.flatMap((t) => t[part] ?? []),
        );
    return isWhole(next) ? [] : [next];
  });
  return {
    targets,
    operations: more(wanted.operations, has.operations),
    code: more(wanted.code, has.code),
    imports: has.imports.includes("*") ? [] : more(wanted.imports, has.imports),
  };
}

/** Where a scope applies, one entry per file. */
export function placesOf(
  { targets }: Pick<Permissions, "targets">,
  pathOf: (document: string) => string | undefined,
) {
  return targets.map(({ document, components, functions, jsx }) => {
    const path = pathOf(document) ?? "a file";
    const parts = [
      ...(components ?? []),
      ...(functions ?? []),
      ...(jsx ?? []).map((name) => `the layout of ${name}`),
    ];
    return {
      path,
      file: fileOf(path),
      parts: parts.length ? list(parts) : "Whole file",
    };
  });
}

/** Why a task ended without a result. */
export function endOf({ state, reason, by, lost }: Task) {
  // What is not lost for good is not called discarded.
  if (state === "cancelled" && lost.length)
    switch (reason) {
      case "external_change":
        return "The file was saved outside Studio, where the draft had changes too. You can bring back what still fits.";
      case "deleted":
        return "The file was deleted or could not be read. You can still copy the changes of the draft.";
      case "session_closed":
      case "expired":
        return "The draft was closed while nobody was there to decide. You can bring it back.";
    }
  if (reason === "discarded_elsewhere")
    return "Another window discarded this draft. The file is as it was.";
  if (state === "rolled_back") return "Discarded. The file is as it was.";
  switch (reason) {
    case "external_change":
      return "The file was saved outside Studio, so this draft was discarded.";
    case "deleted":
      return "The file was deleted, so this draft was discarded.";
    case "expired":
    case "session_closed":
      return `${speakerOf(by.label)} stopped working. Its draft was discarded and you can edit again.`;
    case "reclaimed":
    case "released":
      return "The file was taken back, so this draft was discarded.";
    default:
      return "Cancelled. The file is as it was.";
  }
}
