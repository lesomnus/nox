import type { IncomingMessage, ServerResponse } from "node:http";
import type { BlockedReport } from "../src/client/network";
import { isScreenHost } from "./origins";

/** The policy is a part of a report, with all its hosts. */
const LIMIT = 100_000;

/**
 * Takes what a browser reports about a policy of the screen. A page tells Studio by itself what it
 * was kept from, and this is for its workers. Whoever runs in the screen can write such a report,
 * so it means no more than a message of the frame does.
 */
export async function handleReport(
  req: IncomingMessage,
  res: ServerResponse,
  tell: (blocked: BlockedReport) => void,
) {
  const own = req.headers.origin === `http://${req.headers.host}`;
  if (req.method !== "POST" || !isScreenHost(req) || !own)
    return void res.writeHead(403).end();
  try {
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > LIMIT) return void res.writeHead(413).end();
    }
    const blocked = blockedIn(JSON.parse(body));
    if (blocked) tell(blocked);
    res.writeHead(204).end();
  } catch {
    if (!res.headersSent) res.writeHead(400).end();
  }
}

export function blockedIn(body: unknown): BlockedReport | undefined {
  const report = (body as Record<string, unknown> | null)?.["csp-report"];
  if (!report || typeof report !== "object") return undefined;
  const {
    "blocked-uri": url,
    "effective-directive": directive,
    "status-code": status,
    disposition = "enforce",
  } = report as Record<string, unknown>;
  // Only a document has the status of its answer. It has told already.
  if (typeof url !== "string" || status === 200 || disposition !== "enforce")
    return undefined;
  return {
    url: url.slice(0, 2000),
    directive: String(directive ?? "").slice(0, 100),
  };
}
