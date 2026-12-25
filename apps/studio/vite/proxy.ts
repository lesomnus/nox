import {
  request,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from "node:http";
import type { Duplex } from "node:stream";
import type { Address } from "./edit-server";

export const PREFIX = "/__nox/server";
// Connection headers belong to one hop. The rest identifies the browser, which the edit server
// must not have to trust.
const DROPPED = [
  "host",
  "origin",
  "authorization",
  "cookie",
  "connection",
  "keep-alive",
  "transfer-encoding",
];

/**
 * Whether a request comes from a page this server delivered. The Host has to be a loopback name,
 * or else a foreign domain that resolves to this machine would count as the same origin.
 */
export function isOwnPage(req: IncomingMessage) {
  const { host, origin } = req.headers;
  return isLoopback(req) && origin === "http://" + host;
}

export const isLoopback = ({ headers: { host } }: IncomingMessage) =>
  !!host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);

function forward(req: IncomingMessage, { url, token }: Address) {
  const headers: OutgoingHttpHeaders = { ...req.headers };
  for (const name of DROPPED) delete headers[name];
  headers.authorization = "Bearer " + token;
  return { url: new URL(url), headers };
}

const strip = (url = "") => url.slice(PREFIX.length) || "/";

/** Handles the requests below `PREFIX`, which connect has removed from `req.url`. */
export function proxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  address: Address | undefined,
) {
  const refuse = (status: number, message: string) => {
    if (res.headersSent) return void res.destroy();
    res
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify({ ok: false, error: { message } }));
  };
  if (!isOwnPage(req))
    return refuse(403, "Only a page of this server may do this.");
  if (!address) return refuse(503, "The edit server is not running.");
  const { url, headers } = forward(req, address);
  const upstream = request(
    url,
    { method: req.method, path: req.url, headers },
    (answer) => {
      // The browser logs any other status as an error of the page. A refusal is a normal answer
      // here, such as to an edit of a version that is over, and the body tells which one.
      const refused = answer.statusCode === 409 || answer.statusCode === 422;
      const status = refused ? 200 : (answer.statusCode ?? 502);
      res.writeHead(status, answer.headers);
      answer.pipe(res);
    },
  );
  upstream.on("error", () => refuse(502, "The edit server does not answer."));
  req.pipe(upstream);
}

/** Connects a WebSocket below `PREFIX`. Returns false if the request is for somebody else. */
export function proxyUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  address: Address | undefined,
) {
  if (!req.url?.startsWith(PREFIX + "/")) return false;
  const refuse = (status: string) =>
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.on("error", () => {});
  if (!isOwnPage(req)) {
    refuse("403 Forbidden");
    return true;
  }
  if (!address) {
    refuse("503 Service Unavailable");
    return true;
  }
  const { url, headers } = forward(req, address);
  const upstream = request(url, {
    path: strip(req.url),
    headers: { ...headers, connection: "Upgrade", upgrade: "websocket" },
  });
  upstream.on("upgrade", (answer, target, first) => {
    const lines = ["HTTP/1.1 101 Switching Protocols"];
    for (let i = 0; i < answer.rawHeaders.length; i += 2)
      lines.push(`${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}`);
    socket.write(lines.join("\r\n") + "\r\n\r\n");
    socket.write(first);
    target.write(head);
    target.on("error", () => socket.destroy());
    socket.on("error", () => target.destroy());
    target.on("close", () => socket.destroy());
    socket.on("close", () => target.destroy());
    target.pipe(socket).pipe(target);
  });
  upstream.on("response", (answer) => {
    answer.resume();
    refuse(`${answer.statusCode} ${answer.statusMessage}`);
  });
  upstream.on("error", () => refuse("502 Bad Gateway"));
  upstream.end();
  return true;
}
