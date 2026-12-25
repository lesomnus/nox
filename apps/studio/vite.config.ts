import { fileURLToPath } from "node:url";
import { basename, resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { defaultClientConditions, defineConfig } from "vite";
import { Conflict, ScreenDocument } from "./src/source/document";
import { inspect } from "./src/source/tsx";

const root = fileURLToPath(new URL(".", import.meta.url));
const workspace = resolve(root, "../..");
// Only a file explicitly chosen at startup can be edited. The browser never supplies a path or source text.
const screen = resolve(
  workspace,
  process.env.NOX_SCREEN ?? "apps/studio/fixtures/profile.tsx",
);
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
    alias: { "@screen": screen, "@screen-source": screen + "?raw" },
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
      transform(code, id) {
        if (id === screen) return inspect(code, basename(screen)).preview();
      },
      configureServer(server) {
        const doc = new ScreenDocument(
          () => readFileSync(screen, "utf8"),
          (text) => writeFileSync(screen, text),
        );
        server.middlewares.use("/__nox/edit", async (req, res) => {
          if (
            req.method !== "POST" ||
            req.headers["content-type"] !== "application/json" ||
            req.headers.origin !== "http://" + req.headers.host
          ) {
            res.writeHead(403).end();
            return;
          }
          try {
            let body = "";
            for await (const part of req) {
              body += part;
              if (body.length > 4096) throw new Error("Invalid request");
            }
            const result = doc.commit(JSON.parse(body));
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
