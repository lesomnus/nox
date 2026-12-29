/** Who did something: the server of Vite with the plugin of Studio, or the edit server. */
export type Tracer = "dev" | "edit";
const LIMIT = 50;
// Vite bundles its configuration, so whoever looks at this has another copy of the module.
const key = Symbol.for("nox-studio-trace");
const registry = globalThis as unknown as {
  [key]?: Record<Tracer, string[]>;
};
const lines = (registry[key] ??= { dev: [], edit: [] });

/**
 * Remembers what happened last, for whoever has to find out why Studio does not go on. Nobody sees
 * it otherwise, so it can say more than a log.
 */
export function trace(who: Tracer, text: string) {
  const time = new Date().toISOString().slice(11, 23);
  lines[who].push(`${time} ${text.slice(0, 500)}`);
  if (lines[who].length > LIMIT) lines[who].shift();
}
export const traced = (who: Tracer): readonly string[] => lines[who];
export function forgetTrace() {
  lines.dev.length = lines.edit.length = 0;
}
