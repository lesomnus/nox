import { test as base, expect, type Page } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

export { expect };
export const profile = `import {useState} from "react";
import {Stack, Text, Button} from "@lesomnus/nox";
export default function Profile(){
  const [following,setFollowing]=useState(false);
  const name="Lin Park";
  return <Stack width={420} gap={16} padding={24} background="#232427">
    <Stack direction="row"><Text>{name}</Text></Stack>
    <Text>Designer</Text>
    <Button type="button" onClick={() => setFollowing(!following)}>{following ? "Following" : "Follow"}</Button>
  </Stack>;
}`;

/** One Studio server on a free port, editing a temporary copy of a screen. */
export class Studio {
  constructor(
    readonly page: Page,
    readonly url: string,
    readonly file: string,
  ) {}
  read = () => readFileSync(this.file, "utf8");
  write = (text: string) => writeFileSync(this.file, text);
  /** Wait until the file has exactly this content and Studio is idle again. */
  async saved(text: string) {
    await expect.poll(this.read).toBe(text);
    await expect(this.page.locator(".save-state")).toContainText("Saved to");
  }
  layers = () => this.page.getByRole("treeitem");
  node = (index: number) =>
    this.page.locator(`.art [data-nox-node="n${index}"]`);
  selection = () => this.page.locator(".selection");
  field = (name: string) =>
    this.page.getByRole("spinbutton", { name, exact: true });
  button = (name: string) =>
    this.page.getByRole("button", { name, exact: true });
  async selectLayer(index: number) {
    await this.layers().nth(index).click();
    await expect(this.layers().nth(index)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }
  async center(target: ReturnType<Page["locator"]>) {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  /** Press at the center of an element and move, leaving the button down. */
  async dragBy(target: ReturnType<Page["locator"]>, dx: number, dy: number) {
    const { x, y } = await this.center(target);
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + dx, y + dy, { steps: 5 });
  }
  async choose(name: string, value: string) {
    await this.page.getByRole("combobox", { name, exact: true }).click();
    await this.page.getByRole("option", { name: value, exact: true }).click();
  }
}

export const test = base.extend<{
  source: string;
  agent: "off" | "scripted";
  studio: Studio;
}>({
  source: [profile, { option: true }],
  // Never the account of whoever runs the tests.
  agent: ["off", { option: true }],
  studio: async ({ page, source, agent }, use) => {
    const root = resolve("apps/studio");
    const dir = mkdtempSync(resolve(root, ".screen-"));
    const file = resolve(dir, "profile.tsx");
    writeFileSync(file, source);
    process.env.NOX_SCREEN = file;
    // One edit server can run per state directory, and somebody may be using Studio.
    process.env.NOX_STUDIO_STATE_DIR = resolve(dir, "state");
    process.env.NOX_STUDIO_AGENT = agent;
    const server = await createServer({
      configFile: resolve(root, "vite.config.ts"),
      logLevel: "warn",
      server: { port: 0 },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await server.listen();
      const url = server.resolvedUrls!.local[0];
      await page.goto(url);
      const studio = new Studio(page, url, file);
      await expect(studio.layers().first()).toBeVisible({ timeout: 20000 });
      page.setDefaultTimeout(10_000);
      await use(studio);
      expect(errors).toEqual([]);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
