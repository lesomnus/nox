import { fileURLToPath } from "node:url";
import { basename, relative, resolve, sep } from "node:path";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { defaultClientConditions, defineConfig } from "vite";
import { Conflict, ScreenDocument } from "./src/source/document";
import { inspect } from "./src/source/tsx";

const root = fileURLToPath(new URL(".", import.meta.url));
const workspace = resolve(root, "../..");
const fixtures = resolve(root, "fixtures");
// Only the fixtures and a file explicitly chosen at startup can be edited. The
// browser picks one of these names and never supplies a path or source text.
const chosen = resolve(
  workspace,
  process.env.NOX_SCREEN ?? "apps/studio/fixtures/profile.tsx",
);
let screen = chosen;
const nameOf = (file: string) => relative(workspace, file).split(sep).join("/");
const screens = () => [
  ...new Set([
    chosen,
    ...readdirSync(fixtures)
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => resolve(fixtures, file)),
  ]),
];

async function readJson(req: IncomingMessage) {
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > 4096) throw new Error("Invalid request");
  }
  return JSON.parse(body);
}
const fromStudio = (req: IncomingMessage) =>
  req.method === "POST" &&
  req.headers["content-type"] === "application/json" &&
  req.headers.origin === "http://" + req.headers.host;
export default defineConfig({
  root,
  server: {
    host: "127.0.0.1",
    port: 6010,
    cors: false,
    fs: { allow: [workspace] },
  },
  resolve: {
    conditions: ["nox-source", ...defaultClientConditions],
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    exclude: ["@lesomnus/nox"],
    // Imported by Nox sources, which the startup scan does not visit.
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-dev-runtime",
    ],
  },
  plugins: [
    {
      name: "nox-screen",
      enforce: "pre",
      apply: "serve",
      resolveId(id) {
        if (id === "@screen") return screen;
        if (id === "@screen-source") return screen + "?raw";
      },
      transform(code, id) {
        if (id === screen) return inspect(code, basename(screen)).preview();
      },
      configureServer(server) {
        const open = (file: string) =>
          new ScreenDocument(
            () => readFileSync(file, "utf8"),
            (text) => writeFileSync(file, text),
          );
        let doc = open(screen);
        server.middlewares.use("/__nox/screens", async (req, res) => {
          if (req.method === "GET") {
            res.writeHead(200, { "content-type": "application/json" }).end(
              JSON.stringify({
                current: nameOf(screen),
                screens: screens().map(nameOf),
              }),
            );
            return;
          }
          if (!fromStudio(req)) {
            res.writeHead(403).end();
            return;
          }
          try {
            const { name } = await readJson(req);
            const next = screens().find((file) => nameOf(file) === name);
            if (!next) throw new Error("Unknown screen");
            if (next !== screen) {
              screen = next;
              doc = open(screen);
              // Every page imports the screen under the same name.
              server.moduleGraph.invalidateAll();
              server.ws.send({ type: "full-reload" });
            }
            res.writeHead(204).end();
          } catch (e) {
            res
              .writeHead(400)
              .end(e instanceof Error ? e.message : "Unknown screen");
          }
        });
        server.middlewares.use("/__nox/edit", async (req, res) => {
          if (!fromStudio(req)) {
            res.writeHead(403).end();
            return;
          }
          try {
            const result = doc.commit(await readJson(req));
            res
              .writeHead(200, { "content-type": "application/json" })
              .end(JSON.stringify(result));
          } catch (e) {
            res
              .writeHead(e instanceof Conflict ? 409 : 400)
              .end(e instanceof Error ? e.message : "Edit failed");
          }
        });
      },
    },
  ],
});
