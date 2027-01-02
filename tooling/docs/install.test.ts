import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INSTALL_GUIDES,
  installedBy,
  installing,
} from "../../scripts/pack-studio.mjs";

const root = resolve(import.meta.dirname, "../..");
const numbers = (version: string) => version.split(".").map(Number);
const newer = (a: string, b: string) => {
  const [x, y] = [numbers(a), numbers(b)];
  const at = x.findIndex((n, i) => n !== y[i]);
  return at < 0 ? 0 : y[at] - x[at];
};

describe("the commands that install a release", () => {
  const notes = globSync("docs/releases/studio-v*.md", { cwd: root });
  const [latest] = notes
    .flatMap((path) => /studio-v(\d+\.\d+\.\d+)\.md$/.exec(path)?.[1] ?? [])
    .sort(newer);

  // The notes of a version are written just before its tag, in the same change as these commands.
  it.each(INSTALL_GUIDES)("name the latest version in %s", (path) => {
    const text = readFileSync(resolve(root, path), "utf8");
    expect(installedBy(text)).toEqual([latest]);
  });

  it("name the version of the archive that they are in", () => {
    const text = "```sh\nVERSION=studio-v0.1.5\nnpx nox-studio\n```\n";
    expect(installing(text, "0.2.0-rc.1")).toBe(
      "```sh\nVERSION=studio-v0.2.0-rc.1\nnpx nox-studio\n```\n",
    );
    expect(() => installing("npx nox-studio", "0.2.0")).toThrow("VERSION");
  });
});
