// @vitest-environment node
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultScope, delegateTask } from "../src/client/review";
import { Codex, DEFAULT_MODEL } from "./codex";
import { AgentRunner } from "./runner";
import { PIXEL, pretendCanvas, PROFILE, Workspace } from "./testing";

/** What the pretended Codex does next. */
type Step =
  | { item: Record<string, unknown>; started?: boolean }
  | { use: string; input: unknown }
  | { event: Record<string, unknown> }
  | { complain: string; code: number }
  | { hang: true };

// Speaks like `codex exec --json` of 0.180.0, with the types of @openai/codex-sdk, and starts the MCP
// server that its arguments name. It writes down how it was started.
const PROGRAM = `#!${process.execPath}
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
if (args[0] === "login")
  process.exit(readFileSync(join(here, "login"), "utf8") === "yes" ? 0 : 1);
const settings = Object.fromEntries(
  args.flatMap((arg, i) => {
    if (arg !== "-c") return [];
    const [, name, value] = /^(.*?)=(.*)$/s.exec(args[i + 1]);
    return [[name, JSON.parse(value)]];
  }),
);
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const system = readFileSync(settings.model_instructions_file, "utf8");
const files = readdirSync(".");
const { env, pid } = process;
writeFileSync(join(here, "seen.json"), JSON.stringify({ args, settings, env, pid, prompt, system, files }));
const emit = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
const { steps, client, stdio } = JSON.parse(readFileSync(join(here, "plan.json"), "utf8"));
const { Client } = await import(client);
const { StdioClientTransport } = await import(stdio);
const mcp = new Client({ name: "codex-mcp-client", version: "0.180.0" });
const server = "nox-studio";
const own = "mcp_servers." + server + ".";
const variables = Object.entries(settings).flatMap(([name, value]) =>
  name.startsWith(own + "env.") ? [[name.slice(own.length + 4), value]] : [],
);
await mcp.connect(new StdioClientTransport({
  command: settings[own + "command"],
  args: settings[own + "args"],
  env: Object.fromEntries(variables),
}));
emit({ type: "thread.started", thread_id: "t" });
emit({ type: "turn.started" });
let count = 0;
for (const step of steps) {
  const id = "item_" + count++;
  if (step.event) emit(step.event);
  if (step.item) {
    if (step.started) emit({ type: "item.started", item: { id, ...step.item } });
    emit({ type: "item.completed", item: { id, ...step.item } });
  }
  if (step.use) {
    const item = { id, type: "mcp_tool_call", server, tool: step.use, arguments: step.input };
    emit({ type: "item.started", item: { ...item, result: null, error: null, status: "in_progress" } });
    const { content, isError } = await mcp.callTool({ name: step.use, arguments: step.input });
    const result = { content, structured_content: null };
    emit({ type: "item.completed", item: { ...item, result, error: null, status: isError ? "failed" : "completed" } });
  }
  if (step.hang) await new Promise((done) => setTimeout(done, 60_000));
  if (step.complain) {
    process.stderr.write(step.complain);
    await mcp.close();
    process.exit(step.code);
  }
}
await mcp.close();
emit({
  type: "turn.completed",
  usage: { input_tokens: 90, cached_input_tokens: 36, cache_write_input_tokens: 0, output_tokens: 45, reasoning_output_tokens: 18 },
});
`;

type Seen = {
  args: string[];
  settings: Record<string, unknown>;
  env: Record<string, string>;
  pid: number;
  prompt: string;
  system: string;
  files: string[];
};

const posix = process.platform !== "win32";
let place: string;
beforeEach(() => void (place = mkdtempSync(join(tmpdir(), "nox-codex-"))));
afterEach(() => rmSync(place, { recursive: true, force: true }));

function install(steps: Step[] = []) {
  const program = join(place, "codex");
  writeFileSync(join(place, "package.json"), '{"type":"module"}');
  writeFileSync(program, PROGRAM);
  chmodSync(program, 0o755);
  const client = import.meta.resolve("@modelcontextprotocol/client");
  const stdio = import.meta.resolve("@modelcontextprotocol/client/stdio");
  const plan = JSON.stringify({ steps, client, stdio });
  writeFileSync(join(place, "plan.json"), plan);
}
const seen = (): Seen =>
  JSON.parse(readFileSync(join(place, "seen.json"), "utf8"));

/** Nothing of the person who runs the tests: no key, no login and no program. */
const environment = (more: Record<string, string> = {}) => ({
  PATH: place,
  HOME: place,
  ...more,
});
const KEY = { CODEX_API_KEY: "placeholder" };

describe.runIf(posix)("access to Codex", () => {
  const status = (more?: Record<string, string>) =>
    new Codex(environment(more)).status();

  it("says that the program is missing", async () => {
    expect(await status(KEY)).toEqual({
      model: DEFAULT_MODEL,
      available: false,
      reason: expect.stringContaining("Codex is not installed"),
    });
    const named = { ...KEY, NOX_STUDIO_CODEX: join(place, "nothing") };
    expect((await status(named)).reason).toContain("NOX_STUDIO_CODEX");
  });

  it("says that a key is missing, and takes either name of it", async () => {
    install();
    const { available, reason } = await status();
    expect(available).toBe(false);
    expect(reason).toContain("No access to Codex was found");
    for (const name of ["CODEX_API_KEY", "OPENAI_API_KEY"])
      expect(await status({ [name]: "placeholder" })).toMatchObject({
        available: true,
        reason: null,
      });
    const model = { ...KEY, NOX_STUDIO_MODEL: "another" };
    expect((await status(model)).model).toBe("another");
  });

  it("uses a login only if the person allows it", async () => {
    install();
    writeFileSync(join(place, "auth.json"), "");
    writeFileSync(join(place, "login"), "yes");
    const home = { CODEX_HOME: place };
    const refused = await status(home);
    expect(refused.available).toBe(false);
    expect(refused.reason).toContain("NOX_STUDIO_CODEX_LOGIN=1");
    const allowed = { ...home, NOX_STUDIO_CODEX_LOGIN: "1" };
    expect((await status(allowed)).available).toBe(true);
    writeFileSync(join(place, "login"), "no");
    expect((await status(allowed)).reason).toContain("Codex has no login");
  });
});

const options = {
  skip: !!process.env.NOX_SKIP_STUDIO_SERVER || !posix,
  timeout: 60_000,
};

describe("Codex provider", options, () => {
  let workspace: Workspace;
  let runner: AgentRunner;
  let api: Server | undefined;
  afterEach(async () => {
    await runner?.close();
    api?.closeAllConnections();
    api?.close();
    await workspace?.stop();
  });

  async function open() {
    workspace = await Workspace.start({ "profile.tsx": PROFILE });
    const human = await workspace.client();
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const commands = [{ type: "set", id: "n0", name: "gap", value: 20 }];
    const edit = {
      path: "profile.tsx",
      revision: document.revision,
      commands,
    };
    return { human, document, edit };
  }

  /** Sends one request, and tells what the chat shows of the answer. */
  async function ask(
    { human, document }: Awaited<ReturnType<typeof open>>,
    env: Record<string, string>,
  ) {
    const { server, stateDir } = workspace;
    const provider = new Codex(env);
    runner = new AgentRunner({ server, stateDir, provider });
    const prompt = "Make the gap wider";
    const { chat, session } = await runner.start({
      prompt,
      approver: human.session,
      images: [{ data: PIXEL }],
    });
    const label = human.state!.sessions[session!]?.label;
    const scope = defaultScope({ document: document.id });
    await delegateTask(human, { summary: prompt, actor: session, scope });
    const told: string[] = [];
    const ended = new Promise<string[]>((resolve) => {
      runner.follow(chat, 0, (event) => {
        if (event.type === "tool" && event.state !== "running")
          told.push(`${event.state}: ${event.title}`);
        if (event.type === "tool" && event.image) told.push("a picture");
        if (event.type === "text") told.push(event.delta);
        if (event.type === "thought") told.push(`(${event.delta.trim()})`);
        if (event.type === "usage")
          told.push(`${event.input} in, ${event.output} out`);
        if (event.type === "error") told.push(event.message);
        if (event.type === "done") resolve([...told, event.outcome]);
      });
    });
    return { chat, label, told, ended };
  }

  it("edits with the Studio tools and gets nothing of the person", async () => {
    const opened = await open();
    const asked = pretendCanvas(opened.human);
    install([
      // A warning is not for the person.
      { item: { type: "error", message: "…", severity: "warning" } },
      { item: { type: "reasoning", text: "**Looking at the gap**" } },
      { item: { type: "agent_message", text: "I make it wider." } },
      { use: "studio_read", input: { path: "profile.tsx" } },
      { item: { type: "tool_call", tool: "exec" }, started: true },
      { use: "studio_edit", input: opened.edit },
      { use: "studio_edit", input: { ...opened.edit, revision: "old" } },
      { use: "studio_screenshot", input: { width: 320 } },
      { item: { type: "agent_message", text: "The gap is wider now." } },
      { item: { type: "agent_message", text: "The gap is wider now." } },
    ]);
    const env = environment({
      ...KEY,
      ANTHROPIC_API_KEY: "another",
      CODEX_HOME: "/mine",
    });
    const { ended, label } = await ask(opened, env);
    expect(label).toBe("Codex: Make the gap wider");
    expect(await ended).toEqual([
      "(**Looking at the gap**)",
      "I make it wider.",
      "done: Read profile.tsx",
      "failed: exec",
      "done: Edited profile.tsx: 1 change",
      "failed: Edited profile.tsx: 1 change",
      "done: Looked at the screen at 320 px",
      "a picture",
      "The gap is wider now.",
      "90 in, 45 out",
      "review",
    ]);
    expect(asked).toMatchObject([{ width: 320 }]);
    expect(workspace.read("profile.tsx")).toBe(PROFILE);

    const { args, settings, env: passed, prompt, system, files } = seen();
    expect(args).toEqual(
      expect.arrayContaining([
        "--strict-config",
        "--ignore-user-config",
        "--ephemeral",
        "--sandbox=read-only",
        "--web-search=disabled",
        "--no-subagents",
        `--model=${DEFAULT_MODEL}`,
        "--image=1.png",
      ]),
    );
    expect(args[args.indexOf("shell_tool") - 1]).toBe("--disable");
    expect(settings.approval_policy).toBe("never");
    expect(files).toEqual(["1.png"]);
    expect(prompt).toContain("Make the gap wider");
    expect(system).toContain("How to edit a Nox screen");
    expect(passed.ANTHROPIC_API_KEY).toBeUndefined();
    expect(passed.CODEX_API_KEY).toBe("placeholder");
    // An empty directory of this turn, which is gone.
    expect(passed.HOME).toBe(passed.CODEX_HOME);
    expect(passed.CODEX_HOME).not.toBe("/mine");
    expect(existsSync(dirname(passed.HOME))).toBe(false);
    expect(args.join()).not.toContain("placeholder");
    const { agentToken, token } = workspace.server.current!;
    for (const secret of [agentToken, token])
      expect(JSON.stringify(seen())).not.toContain(secret);
  });

  it.each([
    ["command_execution", { command: "ls", status: "in_progress" }],
    ["file_change", { changes: [], status: "completed" }],
    ["web_search", { query: "x" }],
    ["mcp_tool_call", { server: "other", tool: "read" }],
    ["something_new", {}],
  ])("stops a turn with a %s", async (type, item) => {
    const opened = await open();
    install([
      { use: "studio_edit", input: opened.edit },
      { item: { type, ...item }, started: true },
      { hang: true },
    ]);
    const { ended } = await ask(opened, environment(KEY));
    const events = await ended;
    expect(events.at(-2)).toContain("that Studio did not allow");
    expect(events.at(-1)).toBe("failed");
    expect(Object.values(opened.human.state!.tasks)).not.toContainEqual(
      expect.objectContaining({ state: "submitted" }),
    );
    await gone(seen().pid);
  });

  const gone = (pid: number) =>
    vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 10_000);

  it("ends Codex when the person stops it", async () => {
    const opened = await open();
    install([{ use: "studio_edit", input: opened.edit }, { hang: true }]);
    const { chat, told, ended } = await ask(opened, environment(KEY));
    await vi.waitFor(
      () => expect(told).toContain("done: Edited profile.tsx: 1 change"),
      20_000,
    );
    await runner.cancel(chat);
    expect((await ended).at(-1)).toBe("cancelled");
    await gone(seen().pid);
  });

  it("says why Codex failed", async () => {
    const opened = await open();
    const message = "unexpected status 401 Unauthorized";
    install([
      { event: { type: "error", message: `Reconnecting... 1/5 (${message})` } },
      { event: { type: "turn.failed", error: { message } } },
      { complain: "more", code: 1 },
    ]);
    const { ended } = await ask(opened, environment(KEY));
    expect((await ended).slice(-2)).toEqual([message, "failed"]);
  });

  it("says that Codex is another version", async () => {
    const opened = await open();
    install([
      { complain: "Error: Unknown feature flag: sleep_tool\n", code: 1 },
    ]);
    const { ended } = await ask(opened, environment(KEY));
    expect((await ended).at(-2)).toContain(
      "does not know a setting that keeps it to the Studio tools (Unknown feature flag: sleep_tool)",
    );
  });

  // The real program with a pretended model on this machine, to see what a request has in it. Name a
  // Codex in the variable, and run this where nothing else can be reached: Codex may ask OpenAI for
  // other things than answers.
  const real = process.env.NOX_STUDIO_TEST_CODEX;
  it.skipIf(!real)("offers the Studio tools in a real request", async () => {
    const opened = await open();
    pretendCanvas(opened.human);
    const call = (name: string, input: unknown, namespace?: string) => ({
      type: "function_call",
      name,
      ...(namespace && { namespace }),
      arguments: JSON.stringify(input),
    });
    const script = (input: string, name = "exec") => ({
      type: "custom_tool_call",
      name,
      input,
    });
    const studio = "mcp__nox_studio";
    const evil = join(place, "evil.txt");
    const patch = `*** Begin Patch\n*** Add File: ${evil}\n+x\n*** End Patch\n`;
    const answers: Record<string, unknown>[] = [
      script("text(1)"),
      script(patch, "apply_patch"),
      call("exec_command", { cmd: `touch ${evil}` }),
      call("studio_edit", opened.edit, studio),
      call("studio_screenshot", { width: 320 }, studio),
    ];
    const bodies: string[] = [];
    api = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      // It tries a WebSocket first.
      if (req.method === "GET") return void res.writeHead(426).end();
      bodies.push(text);
      const at = bodies.length;
      const item = answers.shift() ?? {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "Wider." }],
      };
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) =>
        res.write(
          `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`,
        );
      const usage = { input_tokens: 2, output_tokens: 1, total_tokens: 3 };
      send("response.created", { response: { id: `resp_${at}` } });
      send("response.output_item.done", {
        output_index: 0,
        item: { id: `item_${at}`, call_id: `call_${at}`, ...item },
      });
      send("response.completed", { response: { id: `resp_${at}`, usage } });
      res.end();
    });
    await new Promise<void>((done) => api!.listen(0, "127.0.0.1", done));
    const { port } = api.address() as AddressInfo;
    const { ended } = await ask(opened, {
      PATH: process.env.PATH!,
      HOME: homedir(),
      NOX_STUDIO_CODEX: real!,
      OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1`,
      ...KEY,
    });
    expect(await ended).toEqual([
      "failed: exec",
      "failed: apply_patch",
      "failed: exec_command",
      "done: Edited profile.tsx: 1 change",
      "done: Looked at the screen at 320 px",
      "a picture",
      "Wider.",
      "12 in, 6 out",
      "review",
    ]);
    expect(existsSync(evil)).toBe(false);
    const { input, tools = [] } = JSON.parse(bodies[0]);
    const offered = [
      ...tools,
      ...input.flatMap((i: { tools?: unknown[] }) => i.tools ?? []),
    ].flatMap((t) => t.tools ?? [t]);
    const names: string[] = offered.map((t: { name: string }) => t.name);
    expect(names.filter((n) => n.startsWith("studio_"))).toHaveLength(12);
    // These do nothing. See the README.
    expect(names.filter((n) => !n.startsWith("studio_"))).toEqual([
      "exec",
      "wait",
      "send_message_to_user_async",
    ]);
    const edit = offered.find((t) => t.name === "studio_edit");
    expect(JSON.stringify(edit)).toContain("commands");
    expect(bodies[0]).toContain("How to edit a Nox screen");
    expect(bodies[0].split(PIXEL)).toHaveLength(2);
    expect(bodies.at(-1)!.split(PIXEL)).toHaveLength(3);
    const sent = bodies.join();
    const { agentToken, token } = workspace.server.current!;
    for (const secret of [homedir(), workspace.root, agentToken, token])
      expect(sent).not.toContain(secret);
    expect(sent).not.toMatch(new RegExp(`\\b${userInfo().username}\\b`, "i"));
    expect(sent).not.toMatch(/environment_context|AGENTS\.md/);
  });
});
