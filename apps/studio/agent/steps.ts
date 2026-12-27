// What the agent does, in the words of somebody who does not read code.

const list = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
    : (items[0] ?? "");
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];

/** What a request for more permissions is about, such as “changes to PlanCard”. */
export function askedFor(input: unknown) {
  const { targets, operations, code, imports } = (input ?? {}) as Record<
    string,
    unknown
  >;
  const places = (Array.isArray(targets) ? targets : []).flatMap((target) => {
    const { path, components, functions, jsx } = target ?? {};
    const parts = [components, functions, jsx].flatMap(texts);
    if (parts.length) return parts;
    return typeof path === "string" ? [path.split("/").at(-1)!] : [];
  });
  const kinds = texts(code);
  const modules = texts(imports);
  const wanted = [
    ...(places.length ? [`changes to ${list([...new Set(places)])}`] : []),
    ...(texts(operations).length ? ["changes to layout and text"] : []),
    ...(kinds.includes("jsx") ? ["custom elements"] : []),
    ...(kinds.includes("logic") ? ["interactive behavior"] : []),
    ...(modules.length
      ? [`imports from ${modules.includes("*") ? "any module" : list(modules)}`]
      : []),
  ];
  return list(wanted) || "more changes";
}
