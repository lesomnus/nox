import { isValidElement } from "react";

// A component that is shown by itself goes on with the properties of the use it was opened from.
// The frame has them as they are, functions and elements included. A copy that JSON can hold is for
// when the frame loads its document again.

type Props = Readonly<Record<string, unknown>>;
/** What stands for a value that JSON does not have. */
export type Marker =
  | { $nox: "function" }
  | { $nox: "slot"; name: string }
  | { $nox: "date"; at: number }
  | { $nox: "bigint"; text: string }
  | { $nox: "bytes"; values: number[] }
  | { $nox: "map" | "set"; items: unknown[] };
const isMarker = (value: object): value is Marker => "$nox" in value;

/** What fills a slot when nobody knows the elements that the app puts there. */
const Placeholder = ({ name }: { name: string }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minHeight: 32,
      padding: "4px 12px",
      boxSizing: "border-box",
      border: "1px dashed color-mix(in srgb, currentcolor 45%, transparent)",
      borderRadius: 6,
      font: "12px/16px system-ui, sans-serif",
      opacity: 0.7,
    }}
  >
    {name}
  </span>
);

const DEPTH = 8;
const LIMIT = 200_000;
const holdsElement = (value: unknown, depth = 0): boolean =>
  isValidElement(value) ||
  (Array.isArray(value) &&
    depth < 3 &&
    value.some((item) => holdsElement(item, depth + 1)));

/** Whether an object only holds values, also if a library made it with a prototype for defaults. */
function isData(value: object) {
  let proto = Object.getPrototypeOf(value);
  while (proto && proto !== Object.prototype) {
    const own = Object.entries(Object.getOwnPropertyDescriptors(proto));
    const acts = ([name, { value, get }]: (typeof own)[number]) =>
      name !== "constructor" && (!!get || typeof value === "function");
    if (own.some(acts)) return false;
    proto = Object.getPrototypeOf(proto);
  }
  return true;
}
/** The names of an object with those that it has from its prototype. */
function namesIn(value: object) {
  const names: string[] = [];
  for (const name in value) names.push(name);
  return names;
}
/** A value that JSON can hold, or nothing. It throws for one that leads back to itself. */
function packed(
  value: unknown,
  name: string,
  around: readonly object[] = [],
): unknown {
  if (typeof value === "function") return { $nox: "function" } satisfies Marker;
  if (typeof value === "bigint")
    return { $nox: "bigint", text: `${value}` } satisfies Marker;
  if (typeof value !== "object" || value === null)
    return typeof value === "symbol" ? undefined : value;
  if (holdsElement(value)) return { $nox: "slot", name } satisfies Marker;
  if (value instanceof Date)
    return { $nox: "date", at: value.getTime() } satisfies Marker;
  if (around.includes(value)) throw new Error("It has no end.");
  if (around.length > DEPTH) return;
  const inside = [...around, value];
  if (Array.isArray(value))
    return value.map((item) => packed(item, name, inside) ?? null);
  if (value instanceof Uint8Array)
    return { $nox: "bytes", values: [...value] } satisfies Marker;
  if (value instanceof Map || value instanceof Set)
    return {
      $nox: value instanceof Map ? "map" : "set",
      items: [...value].map((item) => packed(item, name, inside) ?? null),
    } satisfies Marker;
  if (!isData(value)) return;
  return Object.fromEntries(
    namesIn(value).map((key) => [
      key,
      packed((value as Props)[key], key, inside),
    ]),
  );
}
/** One that cannot be written down, or is too large, is left out, and the others stay. */
function pack(props: Props): string | undefined {
  const texts: string[] = [];
  let left = LIMIT;
  for (const [name, value] of Object.entries(props))
    try {
      const text = JSON.stringify(packed(value, name));
      if (!text || text.length > left) continue;
      left -= text.length;
      texts.push(`${JSON.stringify(name)}:${text}`);
    } catch {
      // Such as what a library knows about a method of the server.
    }
  if (!texts.length && Object.keys(props).length) return;
  return `{${texts.join()}}`;
}
/** Properties with something in the place of what JSON does not have. */
export function unpack(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(unpack);
  if (isMarker(value))
    switch (value.$nox) {
      case "function":
        return () => undefined;
      case "date":
        return new Date(value.at);
      case "bigint":
        return BigInt(value.text);
      case "bytes":
        return new Uint8Array(value.values);
      case "map":
        return new Map(unpack(value.items) as [unknown, unknown][]);
      case "set":
        return new Set(unpack(value.items) as unknown[]);
      default:
        return <Placeholder name={value.name} />;
    }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, unpack(item)]),
  );
}

const live = new Map<string, Props>();
const storageKey = (key: string) => `nox-given:${key}`;
/** Keeps the properties of a use for as long as the window is open. */
export function keepProps(key: string, props: Props) {
  live.set(key, props);
  const text = pack(props);
  try {
    if (text) sessionStorage.setItem(storageKey(key), text);
    else sessionStorage.removeItem(storageKey(key));
  } catch {
    // The app can have filled it.
  }
}
/** The selected use wins over examples, except for slots and callbacks lost on reload. */
export function propsOf(key: string, examples?: Props): Props | undefined {
  const known = live.get(key);
  if (known) return examples ? { ...examples, ...known } : known;
  try {
    const text = sessionStorage.getItem(storageKey(key));
    if (!text) return examples;
    const saved = JSON.parse(text);
    if (!examples) return unpack(saved) as Props;
    for (const name of Object.keys(examples)) {
      const kind = saved[name]?.$nox;
      if (kind === "slot" || kind === "function") delete saved[name];
    }
    return { ...examples, ...(unpack(saved) as Props) };
  } catch {
    return examples;
  }
}
