import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { buildEditServer } from "./edit-server";

let directory = "";
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

it.skipIf(process.platform === "win32")(
  "tells how far the compiler is while somebody waits for it",
  async () => {
    directory = await mkdtemp(join(tmpdir(), "nox-cargo-"));
    const cargo = join(directory, "cargo");
    await writeFile(
      cargo,
      `#!/bin/sh
echo '{"reason":"compiler-artifact","target":{"name":"serde"}}'
echo '{"reason":"compiler-artifact","target":{"name":"oxc"}}'
sleep 2.5
echo '{"reason":"compiler-artifact","target":{"name":"nox-studio-server"},"executable":"/built"}'
`,
    );
    await chmod(cargo, 0o755);
    vi.stubEnv("PATH", directory + delimiter + process.env.PATH);
    vi.stubEnv("NOX_STUDIO_SERVER", "");
    const lines: string[] = [];
    const log = { info: (text: string) => lines.push(text), error: () => {} };
    expect(await buildEditServer(log, 200)).toBe("/built");
    expect(lines[0]).toContain("The first time takes a few minutes");
    expect(lines[1]).toMatch(
      /^Still compiling the edit server: 2 packages are done after \d+ s…$/,
    );
    expect(lines.at(-1)).toMatch(/^Compiled the edit server in \d+ s\.$/);
    const { length } = lines;
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(lines).toHaveLength(length);
  },
);
