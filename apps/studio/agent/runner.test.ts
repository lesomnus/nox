// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  agentStatus,
  Chat,
  deleteChat,
  listChats,
  openTask,
  pictureUrl,
  startChat,
} from "../src/client/chat";
import type { StudioClient } from "../src/client/client";
import type { ExecutionPolicy, Permissions } from "../src/client/protocol";
import {
  approveExecution,
  approveScope,
  commitTask,
  defaultScope,
  describeChanges,
  denyScope,
  discardTask,
  publishSelection,
  readTask,
  taskPhase,
} from "../src/client/review";
import { isActive } from "../src/client/state";
import { AGENT_PREFIX, handleAgent } from "./http";
import type { Provider } from "./provider";
import { AgentRunner } from "./runner";
import { Scripted } from "./scripted";
import { PIXEL, pretendCanvas, PROFILE, Workspace } from "./testing";

const options = { skip: !!process.env.NOX_SKIP_STUDIO_SERVER, timeout: 60_000 };

describe("chats", options, () => {
  let workspace: Workspace;
  let runner: AgentRunner;
  let http: Server;
  let human: StudioClient;
  let origin: string;
  const chats: Chat[] = [];
  afterEach(async () => {
    for (const chat of chats.splice(0)) chat.close();
    await runner?.close();
    http?.closeAllConnections();
    http?.close();
    await workspace?.stop();
  });

  async function start(
    provider: Provider | null = new Scripted(),
    policy?: ExecutionPolicy,
  ) {
    workspace = await Workspace.start({ "profile.tsx": PROFILE }, policy);
    const { server, stateDir } = workspace;
    runner = new AgentRunner({ server, stateDir, provider });
    http = createServer((req, res) => {
      req.url = req.url!.slice(AGENT_PREFIX.length);
      void handleAgent(req, res, runner);
    });
    await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    human = await workspace.client();
  }
  /** Sends what a browser would add. */
  const agent = () => ({
    url: origin + AGENT_PREFIX,
    fetch: ((url: string, init: RequestInit = {}) =>
      fetch(url, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          "sec-fetch-site": "same-origin",
          ...(init.method && { origin }),
        },
      })) as typeof fetch,
  });

  async function scope(change: Partial<Permissions> = {}) {
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const { id } = document;
    const { revision } = await human.call("document.preview", { document: id });
    const selection = { document: id, revision, node: "n1" };
    const published = await publishSelection(human, selection);
    return { ...defaultScope(published!), ...change };
  }
  async function chat(prompt: string, change?: Partial<Permissions>) {
    const started = await startChat(
      human,
      { prompt, scope: await scope(change) },
      agent(),
    );
    chats.push(started);
    return started;
  }
  const until = <T>(find: () => T) =>
    vi.waitFor(
      () => {
        const found = find();
        expect(found).toBeTruthy();
        return found!;
      },
      { timeout: 15_000 },
    );
  const last = (chat: Chat) => chat.getState().turns.at(-1)!;
  const ended = (chat: Chat) =>
    until(() => (chat.getState().running ? undefined : last(chat).outcome));
  const phase = (chat: Chat, wanted: string) =>
    until(() => {
      const task = openTask(human, chat.getState());
      return task && taskPhase(task) === wanted ? task : undefined;
    });
  const read = () => workspace.read("profile.tsx");

  it("shows the answer of an agent that changed nothing", async () => {
    await start();
    const talk = await chat("Link it to our office");
    expect(await ended(talk)).toBe("answered");
    const said = last(talk).parts.filter((p) => p.type === "text");
    expect(said).toEqual([
      expect.objectContaining({ text: "What is the address of your office?" }),
    ]);
    expect(read()).toBe(PROFILE);
  });

  it("begins with what only a browser knows of the styles", async () => {
    const provider = new Scripted();
    const run = vi.spyOn(provider, "run");
    await start(provider);
    const allowed = await scope();
    const { documents } = human.state!;
    const [document] = Object.keys(documents);
    const { revision } = await human.call("document.preview", { document });
    const publish = (revision: string) =>
      human.call("conditions.publish", {
        ...{ document, revision },
        nodes: { n1: { p: ["32px from 768px up, by md:p-8"] } },
      });
    const asked = async () => {
      const talk = await startChat(
        human,
        { prompt: "Link it to our office", scope: allowed },
        agent(),
      );
      chats.push(talk);
      await ended(talk);
      return run.mock.lastCall![0].prompt;
    };
    await publish(revision);
    expect(await asked()).toMatch(
      /^ *n1 Text .*\[conditional: p 32px from 768px up, by md:p-8\]$/m,
    );
    // Of another version, its layers can be others.
    await publish("other");
    expect(await asked()).not.toContain("[conditional:");
  });

  it("edits, waits for review, goes on with the same task, and saves once", async () => {
    await start();
    expect(await agentStatus(agent())).toMatchObject({
      provider: "scripted",
      available: true,
    });
    const talk = await chat("Please add a follow button");
    expect(await ended(talk)).toBe("review");
    const turn = last(talk);
    expect(turn.selection).toEqual({
      path: "profile.tsx",
      node: "n1",
      name: "Text",
      component: "ProfileCard",
    });
    const titles = turn.parts.map((p) => (p.type === "tool" ? p.title : ""));
    expect(titles).toContain("Edited profile.tsx: 5 changes");
    const steps = turn.parts.flatMap(
      (p) => (p.type === "tool" && p.steps) || [],
    );
    expect(steps).toEqual([
      "Imported `useState` from react",
      "Imported `Button` from @lesomnus/nox",
      "Added state `following` to ProfileCard",
      "Added `toggleFollow` to ProfileCard",
      "Added Button to Stack",
    ]);
    expect(turn.parts.at(-1)).toMatchObject({
      type: "text",
      text: expect.stringContaining("Added a follow button to ProfileCard."),
    });

    let task = await phase(talk, "review");
    expect(task).toMatchObject({
      by: {
        kind: "ai",
        label: expect.stringMatching(/^Scripted agent: .{3,32}$/),
      },
      execution: "pending",
      note: expect.stringContaining("Added a follow button"),
    });
    expect(describeChanges(task.changes[0])).toEqual([
      "Added ProfileCard.following",
      "Added ProfileCard.toggleFollow",
      "Changed the layout of ProfileCard",
      "Imported useState from react; Button from @lesomnus/nox",
    ]);
    const shown = () =>
      human.call("document.preview", { document: task.attached[0] });
    expect((await shown()).source).toBe(PROFILE);
    await approveExecution(human, task);
    expect((await shown()).source).toContain("toggleFollow");

    await talk.send("and make the gap larger", await scope());
    expect(await ended(talk)).toBe("review");
    expect(last(talk).task).toBe(task.id);
    task = await phase(talk, "review");
    expect(read()).toBe(PROFILE);
    const { seq } = await commitTask(human, task);
    await human.reached(seq);
    expect(read()).toContain("gap={16}");
    expect(read()).toContain("toggleFollow");
    const { entries } = human.state!.history;
    expect(entries.map((e) => e.summary)).toEqual([
      "Please add a follow button",
    ]);
    const { document } = entries[0].documents[0];
    const { token } = human.state!.leases[document];
    await human.call("history.undo", { leases: [{ document, token }] });
    expect(read()).toBe(PROFILE);

    // The next message begins a new task.
    await talk.send('Change the title to "Hello"', await scope());
    expect(await ended(talk)).toBe("review");
    expect(last(talk).task).not.toBe(task.id);
    await discardTask(human, await phase(talk, "review"));
    expect(read()).toBe(PROFILE);
  });

  it("asks for permission, and accepts a no", async () => {
    await start();
    const talk = await chat("add a follow button", { imports: [] });
    const asking = await phase(talk, "asks_scope");
    expect(asking.expansion).toMatchObject({
      reason: "A follow button needs its own state and a handler.",
      imports: ["@lesomnus/nox", "react"],
    });
    await denyScope(human, asking);
    // It does what the first scope allows.
    expect(await ended(talk)).toBe("review");
    const task = await phase(talk, "review");
    expect(task.imports).toEqual([]);
    const shown = await human.call("document.preview", {
      document: task.attached[0],
    });
    expect(shown.source).toContain("<Button type=");
    expect(shown.source).not.toContain("useState");
    await discardTask(human, task);
    expect(read()).toBe(PROFILE);

    await talk.send("add a follow button", await scope({ imports: [] }));
    await approveScope(human, await phase(talk, "asks_scope"));
    expect(await ended(talk)).toBe("review");
  });

  it("waits for a permission as long as it takes, and asks once", async () => {
    await start();
    const talk = await chat("Space them out and ask for a chart");
    const asking = await phase(talk, "asks_scope");
    const question = () =>
      last(talk).parts.filter(
        (p) => p.type === "tool" && p.name === "studio_request_scope",
      );
    // The task and the chat come by two connections, and nothing orders them.
    await vi.waitFor(
      () =>
        expect(question()).toMatchObject([
          {
            state: "running",
            title: "Asked for imports from charts",
            asks: "imports from charts",
            steps: ["The chart comes from another module."],
            at: expect.any(Number),
          },
        ]),
      { timeout: 15_000 },
    );
    // The script asks for an answer within a second, and the person takes longer.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(question()).toMatchObject([{ state: "running" }]);
    await approveScope(human, asking);
    expect(await ended(talk)).toBe("review");
    expect(question()).toMatchObject([
      { state: "done", detail: "You allowed it" },
    ]);
    const task = await phase(talk, "review");
    expect(task.imports).toContain("charts");
    expect(last(talk).parts.at(-1)).toMatchObject({
      text: "The gap is 20px, and I may use the chart now.",
    });
  });

  it("keeps the draft for review if the person stops instead of answering", async () => {
    await start();
    const talk = await chat("Space them out and ask for a chart");
    await phase(talk, "asks_scope");
    await talk.cancel();
    expect(await ended(talk)).toBe("stopped");
    const task = await phase(talk, "review");
    expect(task.expansion).toBeNull();
    expect(task.changes).toHaveLength(1);
    await commitTask(human, task);
    expect(read()).toBe(PROFILE.replace("gap={8}", "gap={20}"));
  });

  it("stops at once, also if the agent needs a while to end", async () => {
    let turns = 0;
    let end = () => {};
    const slow: Provider = {
      name: "scripted",
      label: "Slow agent",
      status: async () => ({ model: null, available: true, reason: null }),
      run: async ({ text }) => {
        text(`Turn ${++turns}.`);
        if (turns > 1) return;
        await new Promise<void>((resolve) => (end = resolve));
        text("Too late.");
      },
    };
    await start(slow);
    const talk = await chat("take your time");
    await until(() => last(talk).parts.length);
    const stopped = talk.cancel();
    // Before anybody has answered.
    expect(last(talk).status).toBe("stopping");
    expect(talk.getState().running).toBe(true);
    await stopped;
    expect(await ended(talk)).toBe("cancelled");
    expect(human.state!.tasks.filter(isActive)).toEqual([]);

    // The next one does not work next to it.
    await talk.send("go on", await scope());
    await phase(talk, "working");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(turns).toBe(1);
    end();
    expect(await ended(talk)).toBe("answered");
    expect(turns).toBe(2);
    expect(JSON.stringify(talk.getState().turns)).not.toContain("Too late");
  });

  it("cancels, fails and answers without leaving a task open", async () => {
    await start();
    const talk = await chat("wait for me");
    await phase(talk, "asks_scope");
    await expect(talk.send("more", await scope())).rejects.toThrow("working");
    await talk.cancel();
    expect(await ended(talk)).toBe("cancelled");
    await talk.send("fail now", await scope());
    expect(await ended(talk)).toBe("failed");
    expect(last(talk).parts.at(-1)).toEqual({
      type: "error",
      message: "The scripted agent failed, as asked.",
    });
    await talk.send("what can you do?", await scope());
    expect(await ended(talk)).toBe("answered");

    // Taking the file back ends the turn as well.
    await talk.send("wait again", await scope());
    const { attached } = await phase(talk, "asks_scope");
    await human.call("lease.reclaim", { documents: attached });
    expect(await ended(talk)).toBe("cancelled");
    expect(human.state!.leases[attached[0]].owner).toBe(human.session);
    expect(read()).toBe(PROFILE);
  });

  it("does not start when somebody else edits the file", async () => {
    await start();
    const other = await workspace.client();
    const { targets } = await scope();
    const documents = targets.map((t) => t.document);
    await other.call("lease.acquire", { documents });
    await expect(chat("make the gap larger")).rejects.toMatchObject({
      code: "lease_held",
    });
    const [{ id }] = await listChats(agent());
    const talk = new Chat(human, id, agent());
    chats.push(talk);
    expect(await ended(talk)).toBe("cancelled");
  });

  it("keeps conversations out of the product and over a restart", async () => {
    await start();
    const talk = await chat("make the gap larger");
    await ended(talk);
    const { turns } = talk.getState();
    expect(readdirSync(workspace.root).sort()).toEqual([
      "profile.tsx",
      "state",
    ]);
    const { server, stateDir } = workspace;
    const file = join(stateDir, "chats", talk.id + ".json");
    const { url, agentToken, token } = server.current!;
    for (const secret of [url, agentToken, token])
      expect(readFileSync(file, "utf8")).not.toContain(secret);
    await runner.close();
    runner = new AgentRunner({ server, stateDir, provider: new Scripted() });
    const again = new Chat(human, talk.id, agent());
    chats.push(again);
    await until(() => again.getState().turns.length);
    expect(again.getState().turns).toEqual(turns);
    // The result still waits, although the session that made it is gone.
    const waits = () =>
      human.state!.tasks.filter((t) => t.state === "submitted");
    const [before] = waits();
    // The new session of the agent goes on with it.
    await again.send("make the gap larger", await scope());
    expect(await ended(again)).toBe("review");
    const [task, ...more] = waits();
    expect(more).toEqual([]);
    expect(task.id).toBe(before.id);
    expect(task.actor).not.toBe(before.actor);
    const { seq } = await commitTask(human, task);
    await human.reached(seq);
    await again.send("make the gap larger", await scope());
    expect(await ended(again)).toBe("review");
  });

  it("answers pages of this server only, and tells no secret", async () => {
    await start(null);
    const { url } = agent();
    const status = async (path: string, init?: RequestInit) =>
      (await fetch(url + path, init)).status;
    expect(await status("/status")).toBe(403);
    const site = { "sec-fetch-site": "cross-site" };
    expect(await status("/chats", { headers: site })).toBe(403);
    const post = (headers: Record<string, string>) =>
      status("/chats", { method: "POST", headers, body: "{}" });
    expect(await post({})).toBe(403);
    expect(await post({ origin: "http://evil.test" })).toBe(403);
    expect(await post({ origin })).toBe(400);
    const off = await agentStatus(agent());
    expect(off).toMatchObject({ provider: "off", available: false });
    const said: string[] = [];
    await runner.announce({ info: (text) => said.push(text) });
    expect(said).toEqual([
      "The Assistant is not available. The chat is turned off by NOX_STUDIO_AGENT.",
    ]);
    expect(off.external.config).toContain("mcp.mjs");
    const { agentToken, token } = workspace.server.current!;
    expect(JSON.stringify(off)).not.toContain(agentToken);
    expect(JSON.stringify(off)).not.toContain(token);
    await expect(chat("hello")).rejects.toMatchObject({
      code: "agent_unavailable",
    });
    const missing = await agent().fetch(url + "/chats/nope/events");
    expect(missing.status).toBe(404);
  });

  it("only starts for a person", async () => {
    await start();
    const ai = await workspace.client("ai");
    await until(() => human.state!.sessions[ai.session]);
    await expect(
      runner.start({ prompt: "hello", approver: ai.session }),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("replaces the last message and takes back what it did", async () => {
    await start();
    const talk = await chat("Make the gap larger");
    expect(await ended(talk)).toBe("review");
    const first = await phase(talk, "review");
    await talk.send("Change the title to Hello", await scope(), {
      replaces: 1,
    });
    expect(await ended(talk)).toBe("review");
    const turns = talk.getState().turns;
    expect(turns.map((t) => t.prompt)).toEqual(["Change the title to Hello"]);
    const task = await phase(talk, "review");
    expect(task.id).not.toBe(first.id);
    const { files } = await readTask(human, task.id);
    expect(files[0].source).toContain("gap={8}");
    expect(files[0].source).toContain("Hello");

    // A second message goes on with that draft, so replacing it cannot undo the first one.
    await talk.send("Make the gap larger", await scope());
    expect(await ended(talk)).toBe("review");
    await talk.send("Make this more compact", await scope(), { replaces: 3 });
    expect(await ended(talk)).toBe("review");
    expect((await phase(talk, "review")).id).toBe(task.id);
    await expect(
      talk.send("hello", await scope(), { replaces: 2 }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("replaces a message also if the person hears late that its draft is gone", async () => {
    await start();
    const talk = await chat("Make the gap larger");
    expect(await ended(talk)).toBe("review");
    await phase(talk, "review");
    const next = await scope();
    // Events come later than answers on a slow connection.
    const { socket } = human as unknown as { socket: WebSocket };
    const hear = socket.onmessage!;
    socket.onmessage = (e) => void setTimeout(() => hear.call(socket, e), 500);
    await talk.send("Change the title to Hello", next, { replaces: 1 });
    expect(await ended(talk)).toBe("review");
    const { files } = await readTask(human, (await phase(talk, "review")).id);
    expect(files[0].source).toContain("Hello");
    expect(files[0].source).toContain("gap={8}");
  });

  it("keeps pictures, and gives out nothing else", async () => {
    await start();
    const asked = pretendCanvas(human);
    const talk = await startChat(
      human,
      {
        prompt: "Take a screenshot at 320",
        scope: await scope(),
        images: [{ data: PIXEL }],
        mentions: [{ kind: "file", path: "profile.tsx", write: true }],
      },
      agent(),
    );
    chats.push(talk);
    expect(await ended(talk)).toBe("answered");
    const turn = last(talk);
    expect(asked).toMatchObject([{ width: 320 }]);
    expect(turn.mentions).toEqual([
      { kind: "file", path: "profile.tsx", write: true },
    ]);
    expect(turn.usage!.input).toBeGreaterThan(100);
    const shot = turn.parts.flatMap((p) =>
      p.type === "tool" && p.image ? p.image : [],
    );
    expect(shot).toHaveLength(1);
    const get = (name: string) =>
      agent().fetch(`${origin}${pictureUrl(talk.id, name)}`);
    for (const name of [turn.images[0], shot[0]]) {
      const response = await get(name);
      expect(response.headers.get("content-type")).toBe("image/png");
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.toString("base64")).toBe(PIXEL);
    }
    for (const name of ["..%2F..%2Fagent.json", "x.png", "x.svg"])
      expect((await get(name)).status).toBe(404);
    const svg = Buffer.from("<svg onload='x'/>").toString("base64");
    await expect(
      talk.send("hello", await scope(), { images: [{ data: svg }] }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    // Sent again by its name.
    await talk.send("What is this?", await scope(), {
      images: [{ name: turn.images[0] }],
    });
    expect(await ended(talk)).toBe("answered");
    expect(last(talk).images).toEqual(turn.images);

    await deleteChat(talk.id, agent());
    expect(await listChats(agent())).toEqual([]);
    expect((await get(turn.images[0])).status).toBe(404);
  });

  it("changes several files of one task", async () => {
    await start();
    workspace.write("other.tsx", PROFILE);
    const own = await scope();
    const { document } = await human.call("document.open", {
      path: "other.tsx",
    });
    const talk = await startChat(
      human,
      {
        prompt: "Make the gap larger everywhere",
        scope: { ...own, targets: [...own.targets, { document: document.id }] },
        mentions: [{ kind: "file", path: "other.tsx", write: true }],
      },
      agent(),
    );
    chats.push(talk);
    expect(await ended(talk)).toBe("review");
    const task = await phase(talk, "review");
    // An open draft has to be answered before the conversation can go.
    await expect(deleteChat(talk.id, agent())).rejects.toMatchObject({
      code: "chat_busy",
    });
    const places = last(talk).parts.flatMap((p) =>
      p.type === "tool" && p.places ? p.places : [],
    );
    expect(places.map((p) => p.path).sort()).toEqual([
      "other.tsx",
      "profile.tsx",
    ]);
    expect(places.flatMap((p) => p.nodes)).toEqual(["n0", "n0"]);
    await commitTask(human, task);
    expect(read()).toContain("gap={28}");
    expect(workspace.read("other.tsx")).toContain("gap={28}");
  });
});
