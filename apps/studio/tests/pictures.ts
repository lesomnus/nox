import type { Page } from "@playwright/test";
import { expect } from "./studio";

type Part = { type: string; text?: string; data?: string };
export type Seen = {
  frame: number;
  width: number;
  height: number;
  revision: string;
  shows_your_draft: boolean;
  not_your_version_of?: string[];
  cut_off_right?: string[];
  broken_words?: string[];
  past_their_parent?: string[];
  classes_without_css?: string[];
  note?: string;
  /** The color at a place of the picture. */
  at(x: number, y: number): Promise<string>;
};

/**
 * An agent that somebody runs outside of Studio, with a task about the selection. It says what to
 * call, so a test decides about every step. `launch` is what an MCP client would start.
 */
export async function outsideAgent(
  page: Page,
  launch: { command: string; args: string[]; env?: Record<string, string> },
) {
  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/client"),
    import("@modelcontextprotocol/client/stdio"),
  ]);
  const client = new Client({ name: "outside", version: "1" });
  const env = { ...(process.env as Record<string, string>), ...launch.env };
  await client.connect(new StdioClientTransport({ ...launch, env }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const { content } = await client.callTool({ name, arguments: args });
    return content as Part[];
  };
  const use = async (name: string, args?: Record<string, unknown>) => {
    const answer = JSON.parse((await call(name, args))[0].text!);
    expect(answer.error).toBeUndefined();
    return answer;
  };
  const colorAt = (data: string, x: number, y: number) =>
    page.evaluate(
      async ({ data, x, y }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join();
      },
      { data, x, y },
    );
  /** Why it does not work. */
  const refused = async (name: string, args?: Record<string, unknown>) =>
    JSON.parse((await call(name, args))[0].text!).error.message as string;
  await use("studio_documents");
  return {
    use,
    refused,
    close: () => client.close(),
    /** Hands it a request about what is selected. Returns the path of the screen. */
    async ask(prompt: string): Promise<string> {
      const input = page.getByRole("textbox", { name: "Request" });
      if (!(await input.isVisible())) await page.keyboard.press("Control+j");
      const agents = page.getByRole("combobox", { name: "Agent" });
      if (!(await agents.innerText()).includes("AI agent")) {
        await agents.click();
        await page.getByRole("option", { name: "AI agent" }).click();
      }
      await input.fill(prompt);
      await input.press("Enter");
      const { may_change } = await use("studio_task", { wait_seconds: 20 });
      return may_change.targets[0].path;
    },
    /** Changes a file, or one of its components, in the latest version. */
    async edit(
      path: string,
      commands: (ids: Ids) => object[],
      component?: string,
    ) {
      const { revision, layers } = await use("studio_read", {
        path,
        component,
        include: ["layers"],
      });
      const id = (name: string, index = 0) =>
        (layers as { id: string; name: string }[]).filter(
          (l) => l.name === name,
        )[index].id;
      return use("studio_edit", {
        path,
        component,
        revision,
        commands: commands(id),
      });
    },
    async look(args: Record<string, unknown> = {}): Promise<Seen> {
      const parts = await call("studio_screenshot", args);
      const about = JSON.parse(parts.at(-1)!.text!);
      expect(about.error).toBeUndefined();
      const { data } = parts[0];
      return { ...about, at: (x, y) => colorAt(data!, x, y) };
    },
  };
}
type Ids = (name: string, index?: number) => string;
export type OutsideAgent = Awaited<ReturnType<typeof outsideAgent>>;

export const red = "255,0,0";
export const green = "0,255,0";
export const blue = "0,0,255";
