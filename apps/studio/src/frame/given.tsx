import { isValidElement } from "react";

// A component that is shown by itself goes on with the properties of the use it was opened from.
// The frame has them as they are, functions and elements included. A copy that JSON can hold is for
// when the frame loads its document again.

type Props = Readonly<Record<string, unknown>>;
/** What stands for a value that JSON does not have. */
export type Marker =
  | { $nox: "function" }
  | { $nox: "slot"; name: string }
  | { $nox: "date"; at: number };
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

/** A value that JSON can hold, or nothing. */
function packed(value: unknown, name: string, depth = 0): unknown {
  if (typeof value === "function") return { $nox: "function" } satisfies Marker;
  if (typeof value !== "object" || value === null)
    return typeof value === "bigint" || typeof value === "symbol"
      ? undefined
      : value;
  if (holdsElement(value)) return { $nox: "slot", name } satisfies Marker;
  if (value instanceof Date)
    return { $nox: "date", at: value.getTime() } satisfies Marker;
  if (depth > DEPTH) return;
  if (Array.isArray(value))
    return value.map((item) => packed(item, name, depth + 1) ?? null);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      packed(item, key, depth + 1),
    ]),
  );
}
function pack(props: Props): string | undefined {
  try {
    const text = JSON.stringify(packed(props, ""));
    return text.length > LIMIT ? undefined : text;
  } catch {
    return undefined;
  }
}
/** Properties with something in the place of what JSON does not have. */
export function unpack(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(unpack);
  if (isMarker(value))
    return value.$nox === "function" ? (
      () => undefined
    ) : value.$nox === "date" ? (
      new Date(value.at)
    ) : (
      <Placeholder name={value.name} />
    );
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
  } catch {
    // The app can have filled it.
  }
}
/** The properties of the use that a component was opened from, if they are known. */
export function propsOf(key: string): Props | undefined {
  const known = live.get(key);
  if (known) return known;
  try {
    const text = sessionStorage.getItem(storageKey(key));
    return text ? (unpack(JSON.parse(text)) as Props) : undefined;
  } catch {
    return undefined;
  }
}
