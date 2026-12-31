import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type { ViteDevServer } from "vite";
import { SCREEN_HOST } from "../src/frame/protocol";
import type { FrameNetwork } from "../src/client/network";
import { isolate, keepCookies, type Isolation } from "./isolation";
import { REPORTS, screenPolicy, studioPolicy } from "./network";
import { isLoopback, isOwnPage } from "./proxy";
import { refuseFile } from "./reading";

const page = fileURLToPath(new URL("../src/frame/frame.html", import.meta.url));

const port = ({ headers: { host = "" } }: IncomingMessage) =>
  /:\d+$/.exec(host)?.[0] ?? "";
/** Whether a request is for the origin that runs the screen's code. */
export const isScreenHost = (req: IncomingMessage) =>
  req.headers.host === SCREEN_HOST + port(req);

/**
 * Addresses of Vite and its plugins that do something, such as `/__open-in-editor`. The ones of
 * Studio check for themselves who asks. Connect ignores the case of a path, and so does this.
 */
const internal = (path: string) =>
  path.startsWith("/__") && !path.startsWith("/__nox/");
/** Whether a page of this server asks, and not a link, an image or a script of another site. */
const isOwnRequest = (req: IncomingMessage) =>
  isLoopback(req) &&
  (req.headers.origin === undefined
    ? req.headers["sec-fetch-site"] === "same-origin"
    : isOwnPage(req));

/** Where Vite tells about changes, if that is not the address of the page. */
function updatesOf({ config }: ViteDevServer) {
  const { hmr } = config.server;
  if (typeof hmr !== "object") return undefined;
  const at = hmr.clientPort ?? hmr.port;
  if (!hmr.host && !at) return undefined;
  return `${hmr.protocol ?? "ws"}://${hmr.host ?? SCREEN_HOST}${at ? `:${at}` : ""}`;
}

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
  /** The screen of a frame that does not name one. */
  screen: string,
  network: FrameNetwork,
  isolation: Isolation | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void,
) {
  const path = (req.url ?? "/").split("?")[0].toLowerCase();
  // Vite answers these to anybody. Opening a file in the editor of this machine is for Studio only.
  if (internal(path) && (isScreenHost(req) || !isOwnRequest(req)))
    return void res.writeHead(403).end();
  if (refuseFile(vite.config, req.url ?? "", res)) return;
  isolate(res, isolation, isScreenHost(req));
  const place = { port: port(req), updates: updatesOf(vite) };
  if (!isScreenHost(req)) {
    res.setHeader("content-security-policy", studioPolicy(network, place));
    res.setHeader("x-frame-options", "SAMEORIGIN");
    // Here the page would run the screen's code beside the session of Studio.
    if (/frame(\.|%2e)html$/i.test((req.url ?? "").split(/[?#]/)[0]))
      return void res.writeHead(404).end();
    return next();
  }
  keepCookies(res);
  // Also for a script, because a worker has the policy that comes with it.
  res.setHeader("content-security-policy", screenPolicy(network, place));
  // The version of the screen is all that a frame may ask for, and its browser reports there.
  if (path.startsWith("/__nox/") && ![REPORTS, "/__nox/screen"].includes(path))
    return void res.writeHead(403).end();
  if (!isDocument(req)) return next();
  if (req.method !== "GET") return void res.writeHead(405).end();
  try {
    const html = await vite.transformIndexHtml(
      "/src/frame/frame.html",
      (await readFile(page, "utf8")).replace("%SCREEN%", () =>
        encodeURIComponent(screen),
      ),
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
