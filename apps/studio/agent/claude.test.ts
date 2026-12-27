// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approveScope, defaultScope, delegateTask } from "../src/client/review";
import { Claude, DEFAULT_MODEL } from "./claude";
import { AgentRunner } from "./runner";
import { PIXEL, pretendCanvas, PROFILE, Workspace } from "./testing";

type Schema = { properties?: Record<string, unknown> };
type Body = {
  model: string;
  tools?: { name: string; description?: string; input_schema: Schema }[];
  system?: string | { text: string }[];
  thinking?: unknown;
  output_config?: unknown;
  stream?: boolean;
  messages: { role: string; content: unknown }[];
};
type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };

type Part = { type: string; text?: string };

/** The first request as a text that is the same on every machine and with every version. */
function readable(body: Body) {
  const { model, thinking, output_config, system = [], messages, tools } = body;
  const text = (content: unknown) =>
    typeof content === "string"
      ? content
      : (content as Part[])
          .map((p) => (p.type === "text" ? p.text : `[${p.type}]`))
          .join("\n---\n");
  return [
    "# Settings",
    JSON.stringify({ model, thinking, output_config }, null, 2),
    "# System",
    text(system)
      // This has a hash of the installation in it.
      .replace(/^x-anthropic-billing-header.*$/m, "[billing header]")
      // The components come and go. How they are written is enough.
      .replace(
        /(\n- Layer .*\n(?:- .*\n){2})(?:- .*\n)+/,
        "$1[and the other components]\n",
      ),
    "# Tools",
    // With what they take, because that is a good part of the request.
    ...tools!.map(({ name, description, input_schema }) => {
      const { properties = {}, ...rest } = input_schema;
      const lines = Object.entries(properties).map(
        ([key, value]) => `${key}: ${JSON.stringify(value)}`,
      );
      return [`${name}: ${description}`, ...lines, JSON.stringify(rest)].join(
        "\n",
      );
    }),
    ...messages.flatMap(({ role, content }) => [
      `# ${role}`,
      // What Claude Code tells about the machine and the day.
      role === "system" ? "[environment]" : text(content),
    ]),
  ]
    .join("\n\n")
    .replace(/\b(rev_)?[0-9a-f]{16,64}\b/g, "[revision]")
    .concat("\n");
}

const options = {
  skip: !!process.env.NOX_SKIP_STUDIO_SERVER,
  timeout: 60_000 + 2 * Number(process.env.NOX_STUDIO_TEST_WAIT ?? 0),
};

/** Set it to more than two minutes to see that nothing in the SDK loses patience either. */
const WAIT_MS = Number(process.env.NOX_STUDIO_TEST_WAIT ?? 3000);

/** The real SDK and the real tools with a pretended model, to see what leaves this machine. */
describe("Claude provider", options, () => {
  let workspace: Workspace;
  let runner: AgentRunner;
  let api: Server;
  let config: string;
  const bodies: Body[] = [];

  afterEach(async () => {
    vi.unstubAllEnvs();
    await runner?.close();
    api?.closeAllConnections();
    api?.close();
    await workspace?.stop();
    rmSync(config, { recursive: true, force: true });
  });

  /** Answers one request after the other with these blocks. */
  async function pretend(answers: Block[]) {
    api = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      if (!req.url!.startsWith("/v1/messages") || req.url!.includes("count"))
        return void res.writeHead(404).end("{}");
      const body: Body = JSON.parse(text);
      bodies.push(body);
      const block = body.tools?.length
        ? (answers.shift() ?? { type: "text" as const, text: "Done." })
        : { type: "text" as const, text: "ok" };
      const usage = { input_tokens: 1, output_tokens: 1 };
      const message = {
        id: "msg_" + bodies.length,
        type: "message",
        role: "assistant",
        model: body.model,
        stop_reason: null,
        stop_sequence: null,
        usage,
      };
      const stop = block.type === "tool_use" ? "tool_use" : "end_turn";
      if (!body.stream)
        return void res
          .writeHead(200, { "content-type": "application/json" })
          .end(
            JSON.stringify({ ...message, content: [block], stop_reason: stop }),
          );
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) =>
        res.write(
          `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`,
        );
      send("message_start", { message: { ...message, content: [] } });
      const empty =
        block.type === "text"
          ? { ...block, text: "" }
          : { ...block, input: {} };
      send("content_block_start", { index: 0, content_block: empty });
      const delta =
        block.type === "text"
          ? { type: "text_delta", text: block.text }
          : {
              type: "input_json_delta",
              partial_json: JSON.stringify(block.input),
            };
      send("content_block_delta", { index: 0, delta });
      send("content_block_stop", { index: 0 });
      send("message_delta", {
        delta: { stop_reason: stop, stop_sequence: null },
        usage,
      });
      send("message_stop", {});
      res.end();
    });
    await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
    const { port } = api.address() as AddressInfo;
    config = mkdtempSync(join(tmpdir(), "nox-claude-"));
    vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${port}`);
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    // A login that may be here has to stay out of it, so its directory is not replaced.
    vi.stubEnv("NOX_STUDIO_MODEL", "");
    bodies.length = 0;
  }

  it("has the Studio tools only and does not tell who the person is", async () => {
    const use = (name: string, input: unknown): Block => ({
      type: "tool_use",
      id: "toolu_" + name,
      name: "mcp__nox-studio__" + name,
      input,
    });
    workspace = await Workspace.start({ "profile.tsx": PROFILE });
    const human = await workspace.client();
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const commands = [{ type: "set", id: "n0", name: "gap", value: 20 }];
    await pretend([
      use("studio_task", {}),
      use("studio_read", { path: "profile.tsx" }),
      { ...use("studio_edit", {}), name: "Bash" } as Block,
      use("studio_edit", {
        path: "profile.tsx",
        revision: document.revision,
        commands,
      }),
      use("studio_screenshot", { width: 320 }),
      { type: "text", text: "The gap is wider now." },
    ]);
    const asked = pretendCanvas(human);
    const { server, stateDir } = workspace;
    runner = new AgentRunner({ server, stateDir, provider: new Claude() });
    const status = await runner.status();
    expect(status).toMatchObject({ available: true, model: DEFAULT_MODEL });
    const prompt = "Make the gap wider";
    const { chat, session } = await runner.start({
      prompt,
      approver: human.session,
      images: [{ data: PIXEL }],
    });
    const scope = defaultScope({ document: document.id });
    await delegateTask(human, { summary: prompt, actor: session, scope });
    const events = await new Promise<string[]>((resolve) => {
      const seen: string[] = [];
      runner.follow(chat, 0, (event) => {
        if (event.type === "tool" && event.state !== "running")
          seen.push(`${event.state}: ${event.title}`);
        if (event.type === "text") seen.push(event.delta);
        if (event.type === "tool" && event.image) seen.push("a picture");
        if (event.type === "usage")
          seen.push(
            `${event.input} in, ${event.output} out${event.plan ? ", with a plan" : ""}`,
          );
        if (event.type === "error") seen.push(event.message);
        if (event.type === "done") resolve([...seen, event.outcome]);
      });
    });
    expect(events).toEqual([
      "done: Read the task",
      "done: Read profile.tsx",
      "failed: Bash",
      "done: Edited profile.tsx: 1 change",
      "done: Looked at the screen at 320 px",
      "a picture",
      "The gap is wider now.",
      "6 in, 6 out",
      "review",
    ]);
    expect(asked).toMatchObject([{ width: 320, node: null }]);

    const turns = bodies.filter((b) => b.tools?.length);
    expect(turns).toHaveLength(6);
    for (const { model, tools } of turns) {
      expect(model).toBe(DEFAULT_MODEL);
      const names = tools!.map((t) => t.name);
      // Claude Code adds this one for itself. It does nothing.
      const own = names.filter((n) => n !== "DeferredToolPlaceholder");
      expect(own).toHaveLength(12);
      expect(own.every((n) => n.startsWith("mcp__nox-studio__"))).toBe(true);
    }
    // What the model gets to know before it does anything. Read a change of it like a change of code.
    await expect(readable(turns[0])).toMatchFileSnapshot("request.txt");
    // The attached picture is in the first message, and the screenshot in the last.
    const pictures = turns.map(
      (b) => JSON.stringify(b).split(PIXEL).length - 1,
    );
    expect(pictures[0]).toBe(1);
    expect(pictures.at(-1)).toBe(2);
    const sent = JSON.stringify(bodies);
    const { agentToken, token } = server.current!;
    expect(sent).toContain("How to edit a Nox screen");
    for (const secret of [homedir(), workspace.root, agentToken, token])
      expect(sent).not.toContain(secret);
    expect(sent).not.toMatch(new RegExp(`\\b${userInfo().username}\\b`, "i"));
    expect(sent).not.toMatch(/userEmail|[\w.]+@[\w-]+\.(com|org|net)\b/);
  });

  it("gets one answer to a request for permission, whenever that comes", async () => {
    workspace = await Workspace.start({ "profile.tsx": PROFILE });
    const human = await workspace.client();
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    await pretend([
      {
        type: "tool_use",
        id: "toolu_ask",
        name: "mcp__nox-studio__studio_request_scope",
        input: { reason: "A chart", imports: ["charts"], wait_seconds: 1 },
      },
      { type: "text", text: "Thank you." },
    ]);
    const { server, stateDir } = workspace;
    runner = new AgentRunner({ server, stateDir, provider: new Claude() });
    const prompt = "Add a chart";
    const { chat, session } = await runner.start({
      prompt,
      approver: human.session,
    });
    const scope = defaultScope({ document: document.id });
    const task = await delegateTask(human, {
      summary: prompt,
      actor: session,
      scope,
    });
    const now = () => human.state!.tasks.find((t) => t.id === task.id)!;
    await vi.waitFor(() => expect(now().expansion).toBeTruthy(), 30_000);
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    const turns = () => bodies.filter((b) => b.tools?.length);
    expect(turns()).toHaveLength(1);
    await approveScope(human, now());
    await new Promise<void>((resolve) =>
      runner.follow(chat, 0, (e) => e.type === "done" && resolve()),
    );
    expect(turns()).toHaveLength(2);
    const told = JSON.stringify(turns()[1].messages.at(-1));
    expect(told).toContain("approved");
    expect(told).toContain("charts");
  });

  it("uses a login of Claude Code only if the person allows it", async () => {
    config = mkdtempSync(join(tmpdir(), "nox-claude-"));
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("CLAUDE_CONFIG_DIR", config);
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "");
    vi.stubEnv("NOX_STUDIO_CLAUDE_LOGIN", "");
    const claude = new Claude();
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "a login");
    expect(await claude.status()).toMatchObject({
      available: false,
      reason: expect.stringContaining("email address"),
    });
    vi.stubEnv("NOX_STUDIO_CLAUDE_LOGIN", "1");
    expect((await claude.status()).available).toBe(true);
    vi.stubEnv("NOX_STUDIO_CLAUDE_LOGIN", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "key");
    expect((await claude.status()).available).toBe(true);
  });
});
