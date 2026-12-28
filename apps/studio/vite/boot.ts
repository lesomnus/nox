import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** On every answer of Studio, with a value that no other start of it has. */
export const SERVER_HEADER = "x-nox-studio";
const BOOT = "<!-- What keeps the document alive. -->";
const HOT = "<!-- The connection to the dev server. -->";
const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");
/** As a value in a script that is part of a document. */
const literal = (value: string) =>
  JSON.stringify(value).replaceAll("<", "\\u003c");

/**
 * Keeps Studio's page and its frames from going blank while the dev server is away. They stay as
 * they are, and load again once a server can deliver them. See `src/boot.js`.
 */
export class Boot {
  readonly id = randomUUID();

  private script(kind: "page" | "frame") {
    const code = read("../src/boot.js")
      .replace("__KIND__", () => literal(kind))
      .replace("__SERVER__", () => literal(this.id));
    return `<script>\n${code}</script>`;
  }

  /** Call it before Vite looks at the document. */
  begin(html: string, path: string) {
    const kind = path === "/index.html" ? "page" : "frame";
    return html.replace(BOOT, () => this.script(kind));
  }
  /** Call it after that, because Vite would make a module of its own from the script. */
  end(html: string) {
    return html.replace(
      HOT,
      `<script type="module" onerror="__noxBoot.failed()">import { createHotContext } from "/@vite/client"; __noxBoot.follow(createHotContext("/__nox/boot/"));</script>`,
    );
  }
}
