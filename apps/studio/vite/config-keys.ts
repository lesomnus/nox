import type { StudioConfig } from "../package/index.mjs";

/** The compiler says so if one is missing. */
const KEYS: Record<keyof StudioConfig, true> = {
  root: true,
  screens: true,
  screen: true,
  setup: true,
  vite: true,
  port: true,
  stateDir: true,
  frameNetwork: true,
  frameHosts: true,
  tailwind: true,
  components: true,
};

/** How many letters are missing, extra, wrong or in the place of their neighbour. */
function distance(a: string, b: string) {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(
        rows[i - 1][j] + 1,
        row[j - 1] + 1,
        rows[i - 1][j - 1] + same,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
    }
    rows.push(row);
  }
  return rows[a.length][b.length];
}
function meant(key: string) {
  const [best] = Object.keys(KEYS)
    .map((name) => ({
      name,
      far: distance(key.toLowerCase(), name.toLowerCase()),
    }))
    .sort((a, b) => a.far - b.far);
  return best.far <= Math.max(1, Math.floor(key.length / 4))
    ? best.name
    : undefined;
}

/** What a configuration sets that Studio does not know, and what the person can have meant. */
export const unknownSettings = (config: object) =>
  Object.keys(config)
    .filter((key) => !Object.hasOwn(KEYS, key))
    .map((key) => {
      const name = meant(key);
      return {
        key,
        message: name
          ? `Unknown setting ${key} — did you mean ${name}?`
          : `Unknown setting ${key}.`,
      };
    });
