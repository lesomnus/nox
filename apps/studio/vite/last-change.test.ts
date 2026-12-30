import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hearLastChange } from "./last-change";

let root: string;
let file: string;
let vite: ViteDevServer;
let heard: string[];
beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "nox-watch-")));
  file = join(root, "words.ts");
  writeFileSync(file, "first");
  vite = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
  });
  hearLastChange(vite);
  heard = [];
  vite.watcher.on("change", (path) => heard.push(readFileSync(path, "utf8")));
  // The watcher needs a moment before it hears of anything.
  let n = 0;
  await vi.waitFor(
    () => {
      writeFileSync(file, `ready ${++n}`);
      expect(heard).not.toEqual([]);
    },
    { interval: 100, timeout: 10_000 },
  );
  await vi.waitFor(() => expect(heard.at(-1)).toBe(`ready ${n}`));
});
afterEach(async () => {
  await vite.close();
  rmSync(root, { recursive: true, force: true });
});
const next = (text: string) =>
  vi.waitFor(() => expect(heard.at(-1)).toBe(text), { interval: 1 });
const quiet = () => new Promise((resolve) => setTimeout(resolve, 200));

test("a change right after another one is heard", async () => {
  await quiet();
  for (const text of ["one", "two", "three"]) {
    writeFileSync(file, `${text} saved`);
    await next(`${text} saved`);
    // Everybody has read the file by now.
    writeFileSync(file, `${text} formatted`);
    await next(`${text} formatted`);
  }
});

test("a single change is told of once", async () => {
  await quiet();
  heard.length = 0;
  writeFileSync(file, "alone");
  await next("alone");
  await quiet();
  expect(heard).toEqual(["alone"]);
});

test("the same content saved again is no second change", async () => {
  await quiet();
  heard.length = 0;
  writeFileSync(file, "same");
  await next("same");
  writeFileSync(file, "same");
  await quiet();
  expect(heard).toEqual(["same"]);
});
