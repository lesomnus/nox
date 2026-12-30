// Builds what Studio is made of ahead of the tests: the edit server, its page and Nox. No test
// waits for that then.
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const load = async (name) =>
  (await runnerImport(fileURLToPath(new URL(name, import.meta.url)))).module;
const log = { info: console.log, error: console.error };
try {
  const [server, parts] = [
    await load("edit-server.ts"),
    await load("prebuilt.ts"),
  ];
  await server.buildEditServer(log);
  await parts.prebuildAll(log);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
