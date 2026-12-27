import { mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { isCSSRequest, normalizePath } from "vite";

/** Everything in a text that Tailwind could take for a class. */
export const wordsOf = (text: string) =>
  new Set(
    text
      .split(/[\s"'`]+/)
      .filter((word) => /^[!@*a-z[-]/i.test(word) && !/[={(]$/.test(word)),
  );
/** The words that a text has and the one before did not. */
export function newWords(before: string, now: string) {
  const old = wordsOf(before);
  return [...wordsOf(now)].filter((word) => !old.has(word));
}

/**
 * Shows drafts to Tailwind. It looks for classes in the files on the disk, and a draft is not there,
 * so a class that nothing else uses would have no CSS until somebody saves. Its style sheets get one
 * more source, a file with the drafts beside the state of the edit server.
 */
export class DraftClasses {
  /** The modules of the style sheets that it wrote. */
  private sheets = new Set<string>();
  private fed = new Set<string>();
  private written = "";
  private time = 0;

  private constructor(readonly file: string) {}

  /** Version 3 has its sources in a configuration that nobody else can add to. */
  static async open(root: string, directory: string) {
    try {
      const from = createRequire(join(root, "package.json"));
      const own = await readFile(from.resolve("tailwindcss/package.json"));
      if (Number.parseInt(JSON.parse(String(own)).version) < 4) return;
    } catch {
      return;
    }
    const file = normalizePath(join(directory, "draft-classes.txt"));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "");
    return new DraftClasses(file);
  }

  /** Whether a style sheet has read the drafts. */
  get isRead() {
    return this.sheets.size > 0;
  }

  /** The style sheet with the drafts as a source, if Tailwind writes it. */
  addTo(code: string, id: string) {
    if (!isCSSRequest(id) || !/tailwind|@import/.test(code)) return;
    if (/[?&](raw|url)\b/.test(id) || id.includes("/node_modules/")) return;
    if (/tailwind/.test(code)) this.sheets.add(id);
    return `${code}\n@source ${JSON.stringify(this.file)};\n`;
  }

  /**
   * Tailwind reads a file again only if its time is another one. Those of the disk go in steps of
   * some milliseconds, so a scan between two versions, or while one is half written, would hide the
   * later one for good.
   */
  private async write(text: string) {
    await writeFile(this.file, text);
    this.time = Math.max(Date.now(), this.time + 1);
    await utimes(this.file, new Date(this.time), new Date(this.time));
  }

  /** Takes over the drafts. Returns the modules that have to be made anew for them. */
  async take(drafts: readonly { before: string; now: string }[]) {
    const fresh = drafts
      .flatMap(({ before, now }) => newWords(before, now))
      .filter((word) => !this.fed.has(word));
    const text = drafts.map(({ now }) => now).join("\n");
    // A style sheet that is opened later reads all of them.
    if (text && text !== this.written) await this.write(text);
    this.written = text || this.written;
    for (const word of fresh) this.fed.add(word);
    return fresh.length ? [...this.sheets] : [];
  }
}
