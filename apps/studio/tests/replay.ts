import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { ChatEvent } from "../src/client/chat";
import type { Studio } from "./studio";

type Saved = { title: string; events: ChatEvent[] };

/**
 * Shows a saved conversation in the panel, without an agent. `name` is one of `fixtures/chats`,
 * which come from requests to a real model, or the path of a file from the state directory.
 */
export async function replay({ page }: Studio, name: string) {
  const file = name.includes("/")
    ? name
    : resolve("apps/studio/fixtures/chats", name + ".json");
  const { title, events }: Saved = JSON.parse(readFileSync(file, "utf8"));
  const id = `replay-${basename(file, ".json")}`;

  await page.route(/\/__nox\/agent\/chats$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            chats: [
              {
                id,
                title,
                createdAt: 0,
                updatedAt: 0,
                running: false,
                session: null,
                task: null,
              },
            ],
          },
        })
      : route.fallback(),
  );
  // The page asks again for what came after the last event as soon as an answer ends.
  await page.route(`**/__nox/agent/chats/${id}/events?*`, (route) => {
    const after = Number(
      new URL(route.request().url()).searchParams.get("after"),
    );
    return route.fulfill({
      contentType: "text/event-stream",
      body: events
        .filter((e) => e.id > after)
        .map((e) => `data: ${JSON.stringify(e)}\n\n`)
        .join(""),
    });
  });
  await page.reload();
  const conversations = page.getByRole("button", { name: "Conversations" });
  if (!(await conversations.isVisible())) {
    await page.getByRole("treeitem").first().waitFor();
    await page.keyboard.press("Control+j");
  }
  await conversations.click();
  await page.getByRole("button", { name: title }).first().click();
  const log = page.getByRole("log", { name: "Conversation" });
  await log.getByRole("article").first().waitFor();
  return log;
}

const shots = process.env.NOX_ASK_SHOTS;
/** Keeps a picture in the directory `NOX_ASK_SHOTS`, for somebody who wants to look. */
export const shoot = (page: Page, name: string) =>
  shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined;
