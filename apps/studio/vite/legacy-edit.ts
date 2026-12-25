import type { IncomingMessage, ServerResponse } from "node:http";
import type { Command } from "../../../tooling/catalog";
import { StudioError } from "../src/client/protocol";
import type { EditSession } from "../src/client/session";
import { isOwnPage } from "./proxy";

class Conflict extends Error {}

/**
 * The `/__nox/edit` endpoint from before the edit server: one command per request, saved at once.
 * It remains until the Studio UI uses `src/client`.
 */
export async function legacyEdit(
  req: IncomingMessage,
  res: ServerResponse,
  edit: EditSession,
) {
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json" ||
    !isOwnPage(req)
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
    const result = await perform(edit, JSON.parse(body));
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(result));
  } catch (e) {
    const code = e instanceof StudioError ? e.code : "";
    const conflict =
      e instanceof Conflict ||
      ["revision_conflict", "task_closed", "lease_held"].includes(code) ||
      code === "document_busy";
    res
      .writeHead(conflict ? 409 : 400)
      .end(e instanceof Error ? e.message : "Edit failed");
  }
}

async function perform(edit: EditSession, command: Command) {
  const { revision: at, ...change } = command;
  await edit.refresh();
  // The new client translates IDs after its own edits. This contract never did.
  if (at !== edit.getState().savedRevision)
    throw new Conflict(
      "Source changed. Review the latest version before editing.",
    );
  let done;
  switch (change.type) {
    case "set":
    case "insert":
    case "move":
      done = await edit.apply(change, { at });
      break;
    case "undo":
    case "redo": {
      const { canUndo, canRedo } = edit.getState();
      if (!(change.type === "undo" ? canUndo : canRedo))
        throw new Error("No more changes to " + change.type);
      done = await (change.type === "undo" ? edit.undo() : edit.redo());
      break;
    }
    default:
      throw new Error("Invalid edit");
  }
  const { canUndo, canRedo } = edit.getState();
  return { revision: done.revision, undo: canUndo, redo: canRedo };
}
