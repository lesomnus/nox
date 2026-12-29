// What a screen wanted from another place, in the words of somebody who does not know how a browser
// works. The frame says it, so only what is in these tables is ever shown.

export type BlockedKind =
  | "font"
  | "picture"
  | "style"
  | "script"
  | "data"
  | "live"
  | "media"
  | "page";

const DIRECTIVES: Readonly<Record<string, BlockedKind>> = {
  "font-src": "font",
  "img-src": "picture",
  "style-src": "style",
  "style-src-elem": "style",
  "script-src": "script",
  "script-src-elem": "script",
  "worker-src": "script",
  "connect-src": "data",
  "media-src": "media",
  "frame-src": "page",
};
export function kindOf(url: string, directive: string) {
  if (!Object.hasOwn(DIRECTIVES, directive)) return undefined;
  const kind = DIRECTIVES[directive];
  return kind === "data" && /^wss?:/i.test(url) ? "live" : kind;
}

/** What it is, and what the screen is like without it. */
const WORDS: Readonly<Record<BlockedKind, readonly [string, string]>> = {
  font: ["a font", "text may show in another font"],
  picture: ["a picture", "pictures are missing"],
  style: ["a style sheet", "colors and spacing may be missing"],
  script: ["a script", "parts of it may not work"],
  data: ["data", "content may be missing"],
  live: ["live updates", "nothing updates by itself"],
  media: ["a video or a sound", "videos and sounds are missing"],
  page: ["another page", "the page inside it stays empty"],
};
/** Their style sheets have nothing but fonts. */
const FONTS = ["fonts.googleapis.com"];

/** A place that a screen wanted something from. */
export type Wanted = { host?: string; kinds: readonly BlockedKind[] };
const joined = (all: readonly string[]) =>
  all.length > 1
    ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
    : (all[0] ?? "");
const hasFonts = ({ host }: Wanted) => !!host && FONTS.includes(host);

/** Such as `a picture and data`. Nothing if nobody knows. */
export const wordsOf = (wanted: Wanted) =>
  joined(
    wanted.kinds.map((kind) =>
      kind === "style" && hasFonts(wanted)
        ? "a style sheet (fonts)"
        : WORDS[kind][0],
    ),
  ) || undefined;

/** What it means that all of it stays blocked. */
export function lossOf(all: readonly Wanted[]) {
  const kinds = all.flatMap((wanted) =>
    wanted.kinds.map((kind) =>
      kind === "style" && hasFonts(wanted) ? "font" : kind,
    ),
  );
  const losses = [...new Set(kinds)].map((kind) => WORDS[kind][1]);
  return joined(losses.length ? losses : ["something may be missing"]);
}
