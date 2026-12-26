// Builds the edit server ahead of the tests, so that no test waits for the compiler.
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const path = fileURLToPath(new URL("edit-server.ts", import.meta.url));
const { module } = await runnerImport(path);
try {
  await module.buildEditServer({ info: console.log, error: console.error });
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
