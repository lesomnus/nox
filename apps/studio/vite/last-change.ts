import { readFileSync, statSync } from "node:fs";
import type { ViteDevServer } from "vite";

/** Vite's watcher keeps quiet about a file for 50 ms after it told of a change. */
const QUIET_MS = 50;

/** Larger files are told apart by their time, because reading them takes long. */
const READ_MAX = 1024 * 1024;

/** What is in a file, so that saving the same again is no change. */
function stampOf(file: string) {
  try {
    const { mtimeMs, size } = statSync(file);
    return size > READ_MAX
      ? `${mtimeMs} ${size}`
      : readFileSync(file, "latin1");
  } catch {
    return undefined;
  }
}

/**
 * Tells of a change that comes right after another one. The watcher drops it, and nothing follows,
 * so the page would keep the text between the two, for example if a formatter runs after a save.
 */
export function hearLastChange({ watcher }: Pick<ViteDevServer, "watcher">) {
  const waiting = new Map<string, NodeJS.Timeout>();
  const heard = (file: string) => {
    clearTimeout(waiting.get(file));
    // Now and not a moment later, when the next change can be there already.
    const before = stampOf(file);
    const timer = setTimeout(() => {
      waiting.delete(file);
      const now = stampOf(file);
      // The watcher tells by itself that a file is gone.
      if (before === undefined || now === undefined || before === now) return;
      watcher.emit("change", file);
      watcher.emit("all", "change", file);
    }, QUIET_MS + 10);
    timer.unref();
    waiting.set(file, timer);
  };
  watcher.on("change", heard);
  return () => {
    watcher.off("change", heard);
    for (const timer of waiting.values()) clearTimeout(timer);
  };
}
