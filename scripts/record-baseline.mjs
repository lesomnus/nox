// Records what the stories of a commit look like, for e2e/existing-components.spec.ts.
//   npm run baseline:record            origin/main
//   npm run baseline:record -- <ref>   another commit
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: root, stdio: "inherit", ...options });
const ref = process.argv[2] ?? "origin/main";
const commit = execFileSync("git", ["rev-parse", `${ref}^{commit}`], {
  cwd: root,
  encoding: "utf8",
}).trim();

const checkout = join(mkdtempSync(join(tmpdir(), "nox-baseline-")), "nox");
try {
  run("git", ["worktree", "add", "--detach", checkout, commit]);
  run("npm", ["ci"], { cwd: checkout });
  run("npm", ["run", "build-storybook"], { cwd: checkout });
  rmSync(join(root, "e2e/baseline/stories"), { recursive: true, force: true });
  run("npx", ["playwright", "test", "existing-components"], {
    env: {
      ...process.env,
      NOX_BASELINE: "record",
      NOX_STORYBOOK: join(checkout, "storybook-static"),
    },
  });
  writeFileSync(join(root, "e2e/baseline/commit.txt"), `${commit}\n`);
} finally {
  run("git", ["worktree", "remove", "--force", checkout]);
}
