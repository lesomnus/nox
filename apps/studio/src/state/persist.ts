// View state belongs to the person using Studio and never reaches the product.
const key = "nox.studio";
type Saved = Record<string, unknown>;

function read(): Saved {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return value && typeof value === "object" ? (value as Saved) : {};
  } catch {
    return {};
  }
}
const pending = new Map<string, unknown>();
/** What was saved last, also if it is not written yet. */
export function load<T extends object>(name: string): Partial<T> {
  const value = pending.has(name) ? pending.get(name) : read()[name];
  return value && typeof value === "object" ? (value as Partial<T>) : {};
}
let timer = 0;
export function flush() {
  clearTimeout(timer);
  timer = 0;
  if (!pending.size) return;
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ ...read(), ...Object.fromEntries(pending) }),
    );
  } catch {
    // Studio stays usable when storage is full or denied.
  }
  pending.clear();
}
export function save(name: string, value: unknown) {
  pending.set(name, value);
  timer ||= window.setTimeout(flush, 200);
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flush);
