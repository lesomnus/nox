import type { StudioConfig } from "../package/index.mjs";

type Kind = { takes: string; is(value: unknown): boolean };
const isText = (value: unknown) => typeof value === "string";
const isObject = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const areTexts = (value: unknown) =>
  Array.isArray(value) && value.every(isText);
const isDevice = (value: string) => ["camera", "microphone"].includes(value);
const path: Kind = { takes: "a path in quotes", is: isText };
const port: Kind = {
  takes: "a whole number from 0 to 65535",
  is: (value) =>
    Number.isInteger(value) && Number(value) >= 0 && Number(value) < 65_536,
};
/** The port of the command line, which takes what the setting does. */
export function portFrom(text: string) {
  if (/^\d+$/.test(text) && port.is(Number(text))) return Number(text);
  throw new Error(
    `--port takes ${port.takes}, and not ${JSON.stringify(text)}. 0 is any free port. Leave it out for 6010, or the next free one.`,
  );
}
/** What each setting takes. The compiler says so if one is missing. */
const KEYS: Record<keyof StudioConfig, Kind> = {
  root: path,
  screens: {
    takes: "a path in quotes or a list of them",
    is: (value) => isText(value) || areTexts(value),
  },
  screen: path,
  setup: path,
  vite: {
    takes: "a path in quotes, a configuration of Vite or false",
    is: (value) => isText(value) || isObject(value) || value === false,
  },
  port,
  stateDir: path,
  frameNetwork: {
    takes: '"open", "listed" or "same-origin"',
    // Another text is refused where the mode is read, and nothing opens meanwhile.
    is: isText,
  },
  frameHosts: { takes: "a list of hosts in quotes", is: areTexts },
  crossOriginIsolation: {
    takes: 'true, false, "require-corp" or "credentialless"',
    // Another text is refused at the start.
    is: (value) => isText(value) || typeof value === "boolean",
  },
  devices: {
    takes: 'a list of "camera" and "microphone"',
    is: (value) =>
      areTexts(value) && (value as string[]).every((v) => isDevice(v)),
  },
  tailwind: {
    takes: "true or false",
    is: (value) => typeof value === "boolean",
  },
  components: { takes: "an object with one entry per component", is: isObject },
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

const inWords = (value: unknown) => {
  if (typeof value === "function") return "a function";
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};
/** Settings with a value of another type than they take, which nothing could use. */
export const wrongSettings = (config: object) =>
  Object.entries(config)
    .filter(
      ([key, value]) =>
        value !== undefined &&
        Object.hasOwn(KEYS, key) &&
        !KEYS[key as keyof StudioConfig].is(value),
    )
    .map(([key, value]) => ({
      key,
      message: `${key} takes ${KEYS[key as keyof StudioConfig].takes}, and not ${inWords(value)}.`,
    }));
