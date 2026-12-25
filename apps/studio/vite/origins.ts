import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type { ViteDevServer } from "vite";
import { SCREEN_HOST } from "../src/frame/protocol";

const page = fileURLToPath(new URL("../src/frame/frame.html", import.meta.url));

const port = ({ headers: { host = "" } }: IncomingMessage) =>
  /:\d+$/.exec(host)?.[0] ?? "";
/** Whether a request is for the origin that runs the screen's code. */
export const isScreenHost = (req: IncomingMessage) =>
  req.headers.host === SCREEN_HOST + port(req);

/** A page to look at, and not a module or data that a page asks for. */
const isDocument = ({ headers }: IncomingMessage) =>
  ["document", "iframe", "frame"].includes(
    String(headers["sec-fetch-dest"] ?? ""),
  ) ||
  (!headers["sec-fetch-dest"] && !!headers.accept?.includes("text/html"));

/**
 * Separates Studio from the screen it runs. Nobody else can put Studio in a frame. The origin of
 * the screen has the modules of the screen and nothing that belongs to Studio: every address there
 * is the document that runs the screen, so the app can use any path for its own routes.
 */
export async function separateOrigins(
  vite: ViteDevServer,
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void,
) {
  if (!isScreenHost(req)) {
    res.setHeader("content-security-policy", "frame-ancestors 'self'");
    res.setHeader("x-frame-options", "SAMEORIGIN");
    // Here the page would run the screen's code beside the session of Studio.
    if (/frame(\.|%2e)html$/i.test((req.url ?? "").split(/[?#]/)[0]))
      return void res.writeHead(404).end();
    return next();
  }
  // Browsers ignore IPv6 addresses here, and complain about them.
  const studio = ["127.0.0.1", "localhost"]
    .map((host) => `http://${host}${port(req)}`)
    .join(" ");
  res.setHeader("content-security-policy", `frame-ancestors ${studio}`);
  const path = (req.url ?? "/").split("?")[0];
  // The version of the screen is all that a frame may ask for.
  if (path.startsWith("/__nox/") && path !== "/__nox/screen")
    return void res.writeHead(403).end();
  if (!isDocument(req)) return next();
  if (req.method !== "GET") return void res.writeHead(405).end();
  try {
    const html = await vite.transformIndexHtml(
      "/src/frame/frame.html",
      await readFile(page, "utf8"),
    );
    res
      .writeHead(200, {
        "content-type": "text/html",
        "cache-control": "no-store",
      })
      .end(html);
  } catch (e) {
    next(e);
  }
}
