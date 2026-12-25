import type { IncomingMessage, ServerResponse } from "node:http";
import { StudioError } from "../src/client/protocol";
import { isLoopback, isOwnPage } from "../vite/proxy";
import type { AgentRunner } from "./runner";

export const AGENT_PREFIX = "/__nox/agent";
const BODY_LIMIT = 100_000;
const statuses: Record<string, number> = {
  invalid_request: 400,
  forbidden: 403,
  chat_not_found: 404,
  chat_busy: 409,
  agent_unavailable: 503,
};

/** A browser sends no Origin with a GET, but always tells where the request comes from. */
const isOwnRead = (req: IncomingMessage) =>
  isLoopback(req) && req.headers["sec-fetch-site"] === "same-origin";

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT)
      throw new StudioError("invalid_request", "This message is too long.");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object") return value;
  } catch {
    // Refused below.
  }
  throw new StudioError("invalid_request", "The body must be a JSON object.");
}

/** Handles the requests below `AGENT_PREFIX`, which connect has removed from `req.url`. */
export async function handleAgent(
  req: IncomingMessage,
  res: ServerResponse,
  runner: AgentRunner,
) {
  const reply = (status: number, value: unknown) => {
    if (res.headersSent) return void res.destroy();
    res
      .writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      })
      .end(JSON.stringify(value));
  };
  try {
    const { pathname, searchParams } = new URL(
      req.url ?? "/",
      "http://localhost",
    );
    const [, area, id, action, ...rest] = pathname.split("/");
    const reads = req.method === "GET";
    if (!(reads ? isOwnRead(req) : isOwnPage(req)))
      throw new StudioError(
        "forbidden",
        "Only a page of this server may do this.",
      );
    if (reads && area === "status" && !id)
      return reply(200, await runner.status());
    if (reads && area === "chats" && !id)
      return reply(200, { chats: runner.list() });
    if (reads && area === "chats" && action === "events" && !rest.length) {
      const after = req.headers["last-event-id"] ?? searchParams.get("after");
      return stream(req, res, runner, id, Number(after) || 0);
    }
    if (req.method === "POST" && area === "chats" && !rest.length) {
      const given = await body(req);
      const texts = () => {
        const { prompt, approver } = given;
        if (typeof prompt !== "string" || typeof approver !== "string")
          throw new StudioError(
            "invalid_request",
            "prompt and approver must be strings.",
          );
        return [prompt, approver] as const;
      };
      if (!id) return reply(201, await runner.start(...texts()));
      if (action === "messages")
        return reply(200, await runner.send(id, ...texts()));
      if (action === "cancel") {
        await runner.cancel(id);
        return reply(200, {});
      }
    }
    reply(404, { error: { code: "not_found", message: "Unknown address." } });
  } catch (e) {
    const { code, message } =
      e instanceof StudioError
        ? e
        : { code: "internal", message: "The agent service failed." };
    reply(statuses[code] ?? 500, { error: { code, message } });
  }
}

function stream(
  req: IncomingMessage,
  res: ServerResponse,
  runner: AgentRunner,
  id: string,
  after: number,
) {
  let write = (text: string) => void (first += text);
  let first = "";
  const stop = runner.follow(id, after, (event) =>
    write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`),
  );
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-store",
  });
  write = (text) => void res.write(text);
  write(": connected\n\n" + first);
  const alive = setInterval(() => write(": alive\n\n"), 15_000);
  req.on("close", () => {
    clearInterval(alive);
    stop();
  });
}
