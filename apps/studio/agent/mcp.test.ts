// @vitest-environment node
import { Client as LegacyClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport as LegacyStdio } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioClient } from "../src/client/client";
import type { Permissions } from "../src/client/protocol";
import {
  aiSessions,
  approveExecution,
  approveScope,
  askForMore,
  commitTask,
  defaultScope,
  delegateTask,
  denyScope,
  publishSelection,
} from "../src/client/review";
import { mcpAdapter } from "../vite/edit-server";
import { PROFILE, Workspace } from "./testing";

const launcher = fileURLToPath(new URL("mcp.mjs", import.meta.url));
const FOLLOW = [
  { type: "add_import", module: "react", name: "useState" },
  { type: "add_import", module: "@lesomnus/nox", name: "Button" },
  {
    type: "add_state",
    component: "ProfileCard",
    name: "following",
    init: "false",
  },
  {
    type: "add_function",
    component: "ProfileCard",
    code: "const toggleFollow = () => {\n  setFollowing((value) => !value);\n};",
  },
  {
    type: "insert_jsx",
    id: "n0",
    code: '<Button onClick={toggleFollow}>\n  {following ? "Following" : "Follow"}\n</Button>',
  },
];

const GROUPS = `import { Box, Stack, Text } from "@lesomnus/nox";
export function ProfileCard() {
  return (
    <Stack gap={8}>
      <Text>One</Text>
      <Text>Two</Text>
      <Box padding={8}>
        <Text>Three</Text>
      </Box>
    </Stack>
  );
}
`;

type Content = { type: string; text?: string }[];

const options = { skip: !!process.env.NOX_SKIP_STUDIO_SERVER, timeout: 60_000 };
describe("MCP adapter", options, () => {
  let workspace: Workspace;
  const agents: { close(): Promise<void> }[] = [];
  afterEach(async () => {
    for (const agent of agents.splice(0)) await agent.close();
    await workspace?.stop();
  });

  async function start(files: Record<string, string> = {}) {
    workspace = await Workspace.start({
      "profile.tsx": PROFILE,
      "other.tsx": 'export const title = "Other";\n',
      ...files,
    });
    return workspace.client();
  }

  /** An agent that a person runs, which finds the server through the state directory. */
  async function agent(label = "Scripted") {
    const client = new Client(
      { name: "test", version: "1" },
      { versionNegotiation: { mode: "auto" } },
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [launcher, "--label", label],
      env: {
        ...(process.env as Record<string, string>),
        NOX_STUDIO_MCP: await mcpAdapter(workspace.server.program),
        NOX_STUDIO_STATE_DIR: workspace.stateDir,
      },
      stderr: "inherit",
    });
    await client.connect(transport);
    agents.push(client);
    await client.listTools();
    /** The JSON a tool returns, with the source of a read under `source`. */
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const [first, second] = result.content as Content;
      const view = JSON.parse(first.text!);
      if (second) view.source = second.text;
      expect(!!result.isError).toBe("error" in view);
      return view;
    };
    return { client, use };
  }

  async function session(human: StudioClient, label = "Scripted") {
    const find = () =>
      aiSessions(human.state!).find((s) => s.label === label && !s.task);
    await vi.waitFor(() => expect(find()).toBeTruthy(), { timeout: 5000 });
    return find()!.id;
  }

  /** Delegates the ProfileCard component to the agent. */
  async function delegate(
    human: StudioClient,
    change: Partial<Permissions> = {},
    summary = "Add a follow button",
  ) {
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const actor = await session(human);
    const scope = {
      ...defaultScope({ document: document.id, component: "ProfileCard" }),
      ...change,
    };
    const task = await delegateTask(human, { summary, actor, scope });
    return { document, task };
  }
  const current = (human: StudioClient, id: string) =>
    human.state!.tasks.find((t) => t.id === id)!;

  it("speaks the current protocol and the ones before it", async () => {
    await start();
    const { client } = await agent();
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect(client.getInstructions()).toContain("studio_task");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      "studio_task",
      "studio_selection",
      "studio_documents",
      "studio_read",
      "studio_catalog",
      "studio_edit",
      "studio_undo",
      "studio_request_scope",
      "studio_preview",
      "studio_screenshot",
      "studio_commit",
      "studio_cancel",
    ]);
    const { resources } = await client.listResources();
    for (const { uri } of resources) {
      const { contents } = await client.readResource({ uri });
      expect((contents[0] as { text: string }).text.length).toBeGreaterThan(99);
    }
    const prompt = await client.getPrompt({
      name: "edit_nox_screen",
      arguments: { request: "Make it blue" },
    });
    const { text } = prompt.messages[0].content as { text: string };
    expect(text).toContain("How to edit a Nox screen");
    expect(text).toContain("Make it blue");
    await expect(
      client.readResource({ uri: "nox://../secrets" }),
    ).rejects.toThrow("no such resource");

    // The client in most agents today.
    const old = new LegacyClient({ name: "old", version: "1" });
    await old.connect(
      new LegacyStdio({
        command: await mcpAdapter(workspace.server.program),
        args: ["--state-dir", workspace.stateDir],
      }),
    );
    agents.push(old);
    expect((await old.listTools()).tools).toHaveLength(tools.length);
    await old.ping();
    const result = await old.callTool({ name: "studio_catalog" });
    expect((result.content as Content)[0].text).toContain('"Stack"');
  });

  it("answers malformed messages without ending", async () => {
    await start();
    const program = await mcpAdapter(workspace.server.program);
    const child = spawn(program, ["--state-dir", workspace.stateDir]);
    const answers: { id: unknown; error?: { code: number } }[] = [];
    createInterface({ input: child.stdout }).on("line", (line) =>
      answers.push(JSON.parse(line)),
    );
    const meta = { "io.modelcontextprotocol/protocolVersion": "2030-01-01" };
    for (const line of [
      "not json",
      "[]",
      '{"jsonrpc":"2.0","id":1,"method":"nope"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"rm"}}',
      '{"jsonrpc":"2.0","method":"notifications/unknown"}',
      JSON.stringify({ id: 3, method: "tools/list", params: { _meta: meta } }),
    ])
      child.stdin.write(line + "\n");
    await vi.waitFor(() => expect(answers).toHaveLength(5));
    const codes = answers.map((a) => [a.id, a.error?.code]);
    expect(codes).toEqual(
      expect.arrayContaining([
        [null, -32700],
        [null, -32600],
        [1, -32601],
        [2, -32602],
        [3, -32022],
      ]),
    );
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.stdin.end();
    expect(await ended).toBe(0);
  });

  it("groups, turns, pastes and ungroups in one edit", async () => {
    const human = await start({ "profile.tsx": GROUPS });
    const { use } = await agent();
    const { task } = await delegate(human, {}, "Regroup the texts");
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const edited = await use("studio_edit", {
      path,
      revision,
      commands: [
        { type: "wrap", id: "n1", name: "Stack", to: "n2" },
        { type: "retag", id: "n0", name: "Grid" },
        { type: "unwrap", id: "n3" },
        { type: "paste", id: "n0", source: "<Button>New</Button>" },
      ],
    });
    expect(edited.error).toBeUndefined();
    await use("studio_commit");
    await vi.waitFor(() =>
      expect(current(human, task.id).state).toBe("submitted"),
    );
    const { seq } = await commitTask(human, current(human, task.id));
    await human.reached(seq);
    expect(workspace.read(path).replace(/\s+/g, " ")).toContain(
      '<Grid gap={8}> <Stack gap="sm"> <Text>One</Text> <Text>Two</Text> </Stack> <Text>Three</Text> <Button>New</Button> </Grid>',
    );
  });

  it("edits parts of a property, lists and shared elements", async () => {
    const source = `import { Grid, Stack, Text } from "@lesomnus/nox";
export function ProfileCard() {
  return (
    <Stack below={{ width: 480, gap: 4 }}>
      <Grid columns={["1fr", 80, 90]} />
      {["a", "b"].map((name) => (
        <Text key={name}>Row</Text>
      ))}
      <p style={{ padding: 4 }}>Plain</p>
    </Stack>
  );
}
`;
    const human = await start({ "profile.tsx": source });
    const { use } = await agent();
    const { task } = await delegate(human, {}, "Tidy the rows");
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const edit = (commands: unknown[]) =>
      use("studio_edit", { path, revision, commands });
    const text = { type: "set", id: "n2", name: "content", value: "Line" };
    expect((await edit([text])).error).toBeDefined();
    const edited = await edit([
      { type: "set", id: "n0", name: "below", path: [0, "gap"], value: 8 },
      {
        type: "list",
        id: "n0",
        name: "below",
        op: "insert",
        value: { width: 320, direction: "row" },
      },
      { type: "list", id: "n1", name: "columns", op: "remove", index: 2 },
      { ...text, scope: "template" },
      { type: "set", id: "h0", name: "style", path: ["margin"], value: 2 },
    ]);
    expect(edited.error).toBeUndefined();
    await use("studio_commit");
    await vi.waitFor(() =>
      expect(current(human, task.id).state).toBe("submitted"),
    );
    const { seq } = await commitTask(human, current(human, task.id));
    await human.reached(seq);
    const now = workspace.read(path).replace(/\s+/g, " ");
    expect(now).toContain("{ width: 480, gap: 8 }");
    expect(now).toContain('{ width: 320, direction: "row" }');
    expect(now).toContain('columns={["1fr", 80]}');
    expect(now).toContain("<Text key={name}>Line</Text>");
    expect(now).toContain("style={{ padding: 4, margin: 2 }}");
  });

  it("changes the inside of a component only where that is open", async () => {
    const source = `import { Stack, Text } from "@lesomnus/nox";
function Card({ title }: { title: string }) {
  return (
    <Stack gap={4}>
      <Text>{title}</Text>
      <Text>Card text</Text>
    </Stack>
  );
}
export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>Cards</Text>
      <Card title="One" />
      <Card title="Two" />
    </Stack>
  );
}
`;
    const human = await start({ "profile.tsx": source });
    const { use } = await agent();
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const scope = defaultScope({ document: document.id });
    const actor = await session(human);
    await delegateTask(human, { summary: "Roomier cards", actor, scope });
    const path = "profile.tsx";
    // Each with its line, next to the source.
    const names = (view: { layers: string[] }) =>
      view.layers.map((l) => l.trim().replace(/ :\d+.*/, ""));

    const read = await use("studio_read", { path });
    const screen = ["n3 Stack", "n4 Text", "x0 Card", "x1 Card"];
    expect(names(read)).toEqual(screen);
    expect(read.components).toEqual([{ name: "Card", line: 2, used: 2 }]);
    const { revision } = read;
    const edit = (commands: unknown[], more = {}) =>
      use("studio_edit", { path, revision, commands, ...more });
    const gap = { type: "set", id: "n0", name: "gap", value: 16 };
    const inside = [
      gap,
      { ...gap, scope: "definition" },
      { type: "set_attribute", id: "n0", name: "gap", code: "16" },
      { type: "insert_jsx", id: "n0", code: "<Text>More</Text>" },
      { type: "reparent", id: "n4", parent: "n0" },
    ];
    for (const command of inside) {
      const { error } = await edit([command]);
      expect(error.code).toBe("inside_component");
      expect(error.details).toMatchObject({ component: "Card", index: 0 });
    }
    const include = ["ranges"];
    const { ranges } = await use("studio_read", { path, include });
    const [range] = /^\w+(?= declaration Card :2-9)/.exec(
      ranges.find((r: string) => / Card :/.test(r)),
    )!;
    for (const given of [range, "n0"]) {
      const code = { type: "replace_range", range: given, code: "<Text />" };
      expect((await edit([code])).error.code).toBe("inside_component");
    }
    // The instance is one element, with its properties.
    const title = { type: "set", id: "x0", name: "title", value: "First" };
    expect((await edit([title], { dry_run: true })).valid).toBe(true);

    const component = "Card";
    const lines = await use("studio_read", { path, component });
    const opened = await use("studio_read", {
      path,
      component,
      include: ["layers"],
    });
    expect(names(lines)).toEqual(["n0 Stack", "n1 Text", "n2 Text"]);
    expect(opened.open_component).toBe("Card");
    // Opening it is the choice to change every copy, so the layers ask for no scope.
    expect(opened.layers[0]).toMatchObject({ properties: { gap: 4 } });
    expect(opened.layers[0].scope).toBeUndefined();
    const changed = await edit([gap], { component });
    expect(changed.error).toBeUndefined();
    expect(changed.layers[0].properties.gap).toBe(16);
    // Only what changed is told.
    expect(changed.layers).toHaveLength(1);
    expect(changed.renumbered).toBeUndefined();
    // What is around it is another place.
    const outside = await use("studio_edit", {
      path,
      component,
      revision: changed.revision,
      commands: [{ ...gap, id: "n3" }],
    });
    expect(outside.error.details.component).toBe("Screen");
    const unknown = await use("studio_read", { path, component: "Badge" });
    expect(unknown.error.code).toBe("unknown_component");
    expect(unknown.error.details.components).toEqual(["Card", "Screen"]);
  });

  it("makes a component of elements, and a property of a value", async () => {
    const human = await start();
    const { use } = await agent();
    const path = "profile.tsx";
    const { task } = await delegate(human);
    let { revision } = await use("studio_read", { path });
    const edit = (command: object, more = {}) =>
      use("studio_edit", { path, revision, commands: [command], ...more });

    const extract = { type: "extract", id: "n2", name: "ProfileName" };
    const open = () => current(human, task.id);
    // Nobody is asked for a command that is wrong anyway.
    const { error } = await edit({ ...extract, id: "n99" });
    expect(error).toBeTruthy();
    expect(open().expansion).toBeNull();
    // It needs the whole file, which it asks for by itself.
    const asked = edit(extract);
    await vi.waitFor(() => expect(open().expansion).toBeTruthy(), {
      timeout: 5000,
    });
    expect(open().expansion!.reason).toContain("To make ProfileName");
    await approveScope(human, open());
    const extracted = await asked;
    expect(extracted.error).toBeUndefined();
    const component = "ProfileName";
    const { made } = extracted;
    expect(made).toMatchObject({ component, instance: "x0", properties: [] });
    expect(made.source).toMatch(/^function ProfileName\(\) \{[^]*<Text[^]*\}$/);
    expect(made.note).toContain("`component` as ProfileCard");
    ({ revision } = extracted);

    const code = "function Inner() {\n  return <Text>Name</Text>;\n}";
    const nested = { type: "add_function", component: "ProfileCard", code };
    const inside = (await edit(nested)).error;
    expect(inside.details.reason).toBe("nested_component");
    expect(inside.message).toContain("`extract`");
    const unknown = (await edit({ ...nested, component: "Missing" })).error;
    expect(unknown.message).toMatch(
      /The file has: (?=.*ProfileCard)(?=.*ProfileName).*Footer/,
    );

    const { source } = await use("studio_read", { path, component });
    expect(source).toContain("function ProfileName(");
    const include = ["layers"];
    const { layers } = await use("studio_read", { path, component, include });
    expect(made.layers).toEqual([
      expect.stringMatching(new RegExp(`^${layers[0].id} Text`)),
    ]);
    const exposed = await edit(
      { type: "expose", id: layers[0].id, name: "content", as: "label" },
      { component },
    );
    expect(exposed.error).toBeUndefined();
    const now = await use("studio_read", { path });
    expect(now.source).toMatch(/label = "[^"]+"/);
    // Neither is code that a person has to let run.
    expect(open().execution).toBe("not_needed");
  });

  it("does without a component if the person does not give the file", async () => {
    const human = await start();
    const { use } = await agent();
    const path = "profile.tsx";
    const { task } = await delegate(human);
    const { revision } = await use("studio_read", { path });
    const commands = [{ type: "extract", id: "n2", name: "ProfileName" }];
    const asked = use("studio_edit", { path, revision, commands });
    const open = () => current(human, task.id);
    await vi.waitFor(() => expect(open().expansion).toBeTruthy(), {
      timeout: 5000,
    });
    await denyScope(human, open());
    const { error } = await asked;
    expect(error.code).toBe("out_of_scope");
    expect(error.message).toContain("said no");
  });

  it("asks for the component that gets a new property, and goes on", async () => {
    const plans = (type: string, props: string) =>
      `import { Stack, Text } from "@lesomnus/nox";
${type}
function PlanCard({ price }: ${props}) {
  return <Text>{price}</Text>;
}
export function ProfileCard() {
  return (
    <Stack>
      <PlanCard price="$8" />
      <PlanCard price="$24" />
    </Stack>
  );
}
`;
    const inline = "{ price: string }";
    const human = await start({
      "profile.tsx": plans("", inline),
      "apart.tsx": plans(`type Props = ${inline};`, "Props"),
    });
    const { use } = await agent();
    const expose = { type: "expose", id: "n1", name: "weight", as: "look" };
    /** Edits while the task has only the screen, and answers the question. */
    const attempt = async (path: string, answer: typeof approveScope) => {
      const { document } = await human.call("document.open", { path });
      const task = await delegateTask(human, {
        summary: "Make the price bold",
        actor: await session(human),
        scope: defaultScope({
          document: document.id,
          component: "ProfileCard",
        }),
      });
      const open = () => current(human, task.id);
      const component = "PlanCard";
      const { layers, revision } = await use("studio_read", {
        ...{ path, component },
      });
      const [id] = layers[0].trim().split(" ");
      const given = { path, component, revision };
      const commands = [{ ...expose, id }];
      const dry = await use("studio_edit", {
        ...{ ...given, commands, dry_run: true },
      });
      expect(dry.error.message).toContain("Studio asks the person");
      expect(open().expansion).toBeNull();
      const asked = use("studio_edit", { ...given, commands });
      await vi.waitFor(() => expect(open().expansion).toBeTruthy(), {
        timeout: 5000,
      });
      const { expansion } = open();
      await answer(human, open());
      return { edited: await asked, expansion: expansion!, open };
    };

    const denied = await attempt("profile.tsx", denyScope);
    expect(denied.edited.error).toMatchObject({ code: "out_of_scope" });
    expect(denied.edited.error.message).toContain("without `expose`");
    await use("studio_cancel");

    const given = await attempt("profile.tsx", approveScope);
    expect(given.expansion.reason).toContain("give PlanCard a new property");
    expect(given.expansion.targets).toMatchObject([
      { components: ["PlanCard"] },
    ]);
    expect(given.edited.error).toBeUndefined();
    // Nobody has set it, so nothing looks different.
    const { source } = await use("studio_read", { path: "profile.tsx" });
    expect(source).toContain("<Text weight={look}>{price}</Text>");
    expect(source).toContain(
      'look?: React.ComponentProps<typeof Text>["weight"]',
    );
    expect(source).toContain('<PlanCard price="$8" />');
    expect(given.open().execution).toBe("not_needed");
    await use("studio_cancel");

    // The type is another part of the file.
    const apart = await attempt("apart.tsx", approveScope);
    expect(apart.edited.error).toBeUndefined();
    const [target] = apart.expansion.targets;
    expect(target.components ?? []).toEqual([]);
  });

  it("says which way there is where a text cannot be a property", async () => {
    const human = await start({ "profile.tsx": GROUPS });
    const { use } = await agent();
    await delegate(human);
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const commands = [
      { type: "expose", id: "n0", name: "content", as: "label" },
    ];
    const { error } = await use("studio_edit", { path, revision, commands });
    expect(error.message).toContain("Use `children`");
  });

  it("puts instances of a new component in place of similar elements", async () => {
    const human = await start({
      "profile.tsx": `import { Stack, Text } from "@lesomnus/nox";
export function ProfileCard() {
  return (
    <Stack>
      <Text color="muted">One</Text>
      <Text color="brand">Two</Text>
      <Text color="danger">Three</Text>
    </Stack>
  );
}
`,
    });
    const { use } = await agent();
    const path = "profile.tsx";
    const { document } = await human.call("document.open", { path });
    const actor = await session(human);
    const scope = defaultScope({ document: document.id });
    const task = await delegateTask(human, { summary: "Rows", actor, scope });
    let { revision } = await use("studio_read", { path });
    const edit = async (commands: object[], more = {}) => {
      const given = { path, revision, commands, ...more };
      const view = await use("studio_edit", given);
      expect(view.error).toBeUndefined();
      ({ revision } = view);
      return view;
    };
    const { made } = await edit([{ type: "extract", id: "n1", name: "Row" }]);
    const [id] = made.layers[0].split(" ");
    const { component, instance } = made;
    expect(made.note).toBeUndefined();
    await edit(
      [
        { type: "expose", id, name: "content", as: "label" },
        { type: "expose", id, name: "color", as: "tone" },
      ],
      { component },
    );
    await edit([
      { type: "duplicate", id: instance },
      { type: "duplicate", id: instance },
    ]);
    const { layers } = await use("studio_read", { path });
    const ids = (name: string) =>
      (layers as string[])
        .map((l) => l.trim().split(" "))
        .filter((l) => l[1] === name)
        .map((l) => l[0]);
    const [, second, third] = ids("Row");
    const set = (id: string, name: string, value: string) => ({
      ...{ type: "set", id, name, value },
    });
    await edit([
      set(second, "label", "Two"),
      set(second, "tone", "brand"),
      set(third, "label", "Three"),
      set(third, "tone", "danger"),
      ...ids("Text").map((id) => ({ type: "remove", id })),
    ]);
    const { source } = await use("studio_read", { path });
    expect(source.match(/<Row.*/g)).toEqual([
      "<Row />",
      '<Row label="Two" tone="brand" />',
      '<Row label="Three" tone="danger" />',
    ]);
    // None of it is code that a person has to let run.
    await vi.waitFor(() =>
      expect(current(human, task.id).drafts[0].revision).toBe(revision),
    );
    expect(current(human, task.id).execution).toBe("not_needed");
  });

  it("tells what an edit does to the layout, and takes no picture without the code", async () => {
    const human = await start();
    const { use } = await agent();
    const path = "profile.tsx";
    const { document } = await delegate(human);
    const { id } = document;
    const { revision: first } = document;
    await publishSelection(human, {
      ...{ document: id, revision: first, node: "n0" },
    });
    // In place of the page of the person.
    let asked = 0;
    human.listen((message) => {
      if (message.type !== "event" || message.event !== "capture.requested")
        return;
      const { capture, layout } = message.data;
      expect(layout).toBe(true);
      asked++;
      const draft = human
        .state!.tasks.flatMap((t) => t.drafts)
        .find((d) => d.document === id);
      const revision = draft?.revision ?? first;
      const found = revision === first ? ["n1"] : ["n1", "n2"];
      void human.call("capture.resolve", {
        capture,
        layout: { revision, frame: 480, broken: found },
      });
    });
    let { revision } = await use("studio_read", { path });
    const edit = async (commands: object[]) => {
      const view = await use("studio_edit", { path, revision, commands });
      expect(view.error).toBeUndefined();
      ({ revision } = view);
      return view;
    };
    const set = (name: string, value: unknown) => [
      { type: "set", id: "n0", name, value },
    ];
    const { layout_problems } = await edit(set("gap", 24));
    expect(layout_problems).toEqual({ broken_words: ["n2"], frame: 480 });
    expect(asked).toBe(2);
    // The version before is known already, and nothing is new.
    expect((await edit(set("gap", 28))).layout_problems).toBeUndefined();
    expect(asked).toBe(3);
    // A color moves nothing.
    await edit(set("background", "surface"));
    expect(asked).toBe(3);

    expect((await edit(FOLLOW)).note).toContain("does not run");
    const seen = await use("studio_screenshot", { path });
    expect(seen.shows_your_draft).toBe(false);
    expect(seen.note).toContain("has not been allowed to run");
  });

  it("sets a property that it has made a moment before", async () => {
    const card = `import { Text } from "@lesomnus/nox";

export function Offer() {
  return <Text weight="bold">Offer</Text>;
}
`;
    const page = `import { Stack, Text } from "@lesomnus/nox";
import { Offer } from "./offer";

function Price({ price }: { price: string }) {
  return (
    <Text color="muted" weight="regular">
      {price}
    </Text>
  );
}

export function ProfileCard() {
  return (
    <Stack>
      <Price price="$8" />
      <Offer />
    </Stack>
  );
}
`;
    const human = await start({ "profile.tsx": page, "offer.tsx": card });
    const { use } = await agent();
    const { task } = await delegate(human);
    const targets = [{ path: "profile.tsx" }, { path: "offer.tsx" }];
    const asked = use("studio_request_scope", { reason: "Both.", targets });
    const open = () => human.state!.tasks.find((t) => t.id === task.id)!;
    await vi.waitFor(() => expect(open().expansion).toBeTruthy());
    await approveScope(human, open());
    expect((await asked).answer).toBe("approved");

    const edit = async (path: string, commands: object[], component?: string) =>
      use("studio_edit", {
        path,
        revision: (await use("studio_read", { path })).revision,
        commands,
        ...(component && { component }),
      });
    const expose = (id: string, name: string, as: string) => ({
      ...{ type: "expose", id, name, as },
    });
    const set = (id: string, name: string, value: string) => ({
      ...{ type: "set", id, name, value },
    });
    // In the same file, and in another that nobody has saved yet.
    const both = [
      expose("n0", "color", "tone"),
      expose("n0", "weight", "priceWeight"),
    ];
    const price = await edit("profile.tsx", both, "Price");
    expect(price.error).toBeUndefined();
    const weight = expose("n0", "weight", "weight");
    const offer = await edit("offer.tsx", [weight], "Offer");
    expect(offer.error).toBeUndefined();
    const wrong = await edit("profile.tsx", [set("x0", "tone", "greenish")]);
    expect(wrong.error.message).toContain('"success"');
    const missing = await edit("profile.tsx", [set("x0", "size", "xl")]);
    expect(missing.error.message).toBe(
      "x0 is Price, which has no property `size` to set. It takes `price`, `tone`, `priceWeight`.",
    );
    const done = await edit("profile.tsx", [
      set("x0", "tone", "success"),
      set("x0", "priceWeight", "semibold"),
      set("x1", "weight", "medium"),
    ]);
    expect(done.error).toBeUndefined();
    const { source } = await use("studio_read", { path: "profile.tsx" });
    expect(source).toContain(
      '<Price price="$8" tone="success" priceWeight="semibold" />',
    );
    expect(source).toContain('<Offer weight="medium" />');
    expect(open().execution).toBe("not_needed");
  });

  it("gets all of a long request", async () => {
    const human = await start();
    const { use } = await agent();
    const request = `${"Please look at every line of the card. ".repeat(12)}\n\n- And keep the name.`;
    const { task } = await delegate(human, {}, request);
    expect(task.summary).toHaveLength(160);
    expect((await use("studio_task")).request).toBe(request);
  });

  it("takes back its last edits", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human);
    const path = "profile.tsx";
    let { revision } = await use("studio_read", { path });
    const set = async (id: string, name: string, value: unknown) => {
      const commands = [{ type: "set", id, name, value }];
      ({ revision } = await use("studio_edit", { path, revision, commands }));
    };
    await set("n0", "gap", 16);
    await set("n0", "padding", 32);
    await set("n2", "content", "Engineer ".repeat(20));
    const { steps } = await use("studio_task");
    expect(steps).toHaveLength(3);
    expect(steps[0]).toEqual({
      paths: [path],
      commands: [{ type: "set", id: "n0", name: "gap", value: 16 }],
    });
    expect(steps[2].commands[0].value).toHaveLength(80);

    const undone = await use("studio_undo", { steps: 2 });
    expect(undone).toMatchObject({ taken_back: 2, files: [{ path }] });
    expect(undone.files[0].layers[0]).toMatch(/^n0 Stack :\d+$/);
    // Only what changed back is told with its values.
    const { restored } = undone.files[0];
    expect(restored.map((l: { id: string }) => l.id)).toEqual(["n0", "n2"]);
    expect(restored[0].properties).toEqual({ gap: 16, padding: 24 });
    expect(restored[1].properties.content).toBe("Designer");
    const include = ["layers"];
    const { layers } = await use("studio_read", { path, include });
    expect(layers[0].properties).toEqual({ gap: 16, padding: 24 });
    // It goes on from there.
    ({ revision } = undone.files[0]);
    await set("n0", "gap", 12);
    expect((await use("studio_undo", { steps: 5 })).error).toMatchObject({
      code: "history_conflict",
      message: "Only the last 2 edits of this draft can be taken back.",
    });
    expect((await use("studio_undo", { steps: 2 })).note).toContain("Nothing");
    await vi.waitFor(() => expect(current(human, task.id).changes).toEqual([]));
  });

  it("says that a draft runs only once a browser has run it", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human);
    const path = "profile.tsx";
    const [document] = task.attached;
    const { revision: before } = await use("studio_read", { path });
    await human.call("selection.publish", {
      selection: { document, revision: before },
    });
    const commands = [{ type: "set", id: "n0", name: "gap", value: 16 }];
    const { revision } = await use("studio_edit", {
      path,
      revision: before,
      commands,
    });
    const report = (diagnostics: { message: string }[]) =>
      human.call("preview.report", {
        document,
        revision,
        stage: "render",
        diagnostics,
      });
    const silent = await use("studio_preview");
    expect(silent.files[0].note).toContain("Do not say that it works");
    // The page answers while the agent asks.
    const asked = use("studio_preview");
    setTimeout(() => void report([]), 2000);
    expect((await asked).files).toEqual([
      expect.objectContaining({ path, problems: [], note: "" }),
    ]);
    await report([{ message: "“./words” has no export “subtitle”." }]);
    expect(await use("studio_preview")).toMatchObject({
      ok: false,
      files: [
        {
          problems: [
            {
              stage: "render",
              message: "“./words” has no export “subtitle”.",
            },
          ],
        },
      ],
    });
  });

  it("holds code to the properties of Nox and to the types of the app", async () => {
    const human = await start();
    const { use } = await agent();
    await delegate(human);
    const tool = await workspace.client("tool");
    const seen: { source: string; base: string }[] = [];
    tool.listen(async (message) => {
      if (message.type !== "event" || message.event !== "check.requested")
        return;
      const { check } = message.data;
      const { files } = await tool.call("check.files", { check });
      seen.push(...files);
      const [{ document }] = files;
      const errors = [{ document, line: 7, message: "No." }];
      await tool.call("check.resolve", { check, errors });
    });
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const write = (name: string, code: string) => ({
      path,
      revision,
      commands: [{ type: "set_attribute", id: "n0", name, code }],
    });
    const { error } = await use(
      "studio_edit",
      write("onOpenChange", "() => {}"),
    );
    expect(error.details.reason).toBe("unknown_attribute");
    expect(error.message).toContain("Stack has no property `onOpenChange`.");

    const edit = write("onClick", "() => {}");
    const errors = [{ path, line: 7, message: "No." }];
    const checked = await use("studio_edit", { ...edit, dry_run: true });
    expect(checked).toMatchObject({ valid: true, type_errors: errors });
    expect(checked.revision).toBeUndefined();
    expect(seen[0].base).toBe(PROFILE);
    expect(seen[0].source).toContain("onClick");
    expect((await use("studio_edit", edit)).type_errors).toEqual(errors);
    // It holds the result back once, since not every error can be fixed.
    expect((await use("studio_commit")).error).toMatchObject({
      code: "type_errors",
      details: { type_errors: errors },
    });
    expect(await use("studio_commit")).toMatchObject({
      result: "submitted",
      type_errors: errors,
    });

    const gone = tool.call("check.files", { check: "k-99" });
    await expect(gone).rejects.toThrow("no such check");
  });

  it("tells of an error in a file that is not in the draft", async () => {
    const human = await start();
    const { use } = await agent();
    await delegate(human);
    const tool = await workspace.client("tool");
    const at = { path: "src/router.tsx", line: 7, message: "No." };
    tool.listen(async (message) => {
      if (message.type !== "event" || message.event !== "check.requested")
        return;
      const { check } = message.data;
      await tool.call("check.resolve", { check, errors: [at] });
    });
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const commands = [
      { type: "set_attribute", id: "n0", name: "gap", code: "1 + 1" },
    ];
    const edited = await use("studio_edit", { path, revision, commands });
    expect(edited.type_errors).toEqual([{ ...at, not_in_draft: true }]);
    expect((await use("studio_commit")).error.code).toBe("type_errors");
    expect((await use("studio_commit")).result).toBe("submitted");
  });

  it("does not hold an edit or a result back for a check that never ends", async () => {
    const human = await start();
    const { use } = await agent();
    await delegate(human);
    // It listens and says nothing.
    await workspace.client("tool");
    const path = "profile.tsx";
    let { revision } = await use("studio_read", { path });
    const write = async (code: string) => {
      const commands = [{ type: "set_attribute", id: "n0", name: "gap", code }];
      const edited = await use("studio_edit", { path, revision, commands });
      expect(edited).toMatchObject({ types: "not checked" });
      ({ revision } = edited);
    };
    await write("1 + 1");
    // The next ones do not wait as long.
    const began = Date.now();
    await write("1 + 2");
    expect((await use("studio_commit")).result).toBe("submitted");
    expect(Date.now() - began).toBeLessThan(11_000);
  });

  it("holds a result back twice at most, whatever the errors say", async () => {
    const human = await start();
    const { use } = await agent();
    await delegate(human);
    const tool = await workspace.client("tool");
    let count = 0;
    tool.listen(async (message) => {
      if (message.type !== "event" || message.event !== "check.requested")
        return;
      const { check } = message.data;
      const { files } = await tool.call("check.files", { check });
      const [{ document }] = files;
      // Another one each time, and more than an agent needs.
      const text = `${++count} ${"long ".repeat(100)}`;
      const errors = Array.from({ length: 30 }, (_, line) => ({
        document,
        line: line + 1,
        message: text,
      }));
      await tool.call("check.resolve", { check, errors });
    });
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const commands = [
      { type: "set_attribute", id: "n0", name: "gap", code: "1 + 1" },
    ];
    const edited = await use("studio_edit", { path, revision, commands });
    expect(edited.type_errors).toHaveLength(5);
    expect(edited.type_errors[0].message).toHaveLength(300);
    expect(edited.more_type_errors).toBe(25);
    expect((await use("studio_commit")).error.code).toBe("type_errors");
    expect((await use("studio_commit")).error.code).toBe("type_errors");
    expect((await use("studio_commit")).result).toBe("submitted");
  });

  it("knows every component that code names", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human);
    const path = "profile.tsx";
    const insert = async (code: string) => {
      const { revision } = await use("studio_read", { path });
      const commands = [{ type: "insert_jsx", id: "n0", code }];
      return use("studio_edit", { path, revision, commands });
    };
    const { error } = await insert("<Card>x</Card>");
    expect(error.details.reason).toBe("unknown_component");
    expect(error.message).toContain("Nothing in this file is called Card.");
    expect((await insert("<Divider />")).error).toBeUndefined();
    await vi.waitFor(() =>
      expect(current(human, task.id).drafts[0].source).toMatch(
        /import \{[^}]*Divider[^}]*\} from "@lesomnus\/nox"/,
      ),
    );
  });

  it("changes single classes, next to what others changed", async () => {
    const page = (list: string, more = "") =>
      `import styles from "./card.module.css";
export function ProfileCard() {
  return (
    <main${list && ` className="${list}"`}>
      <h1 className={styles.title}>Title</h1>
    </main>
  );
}
${more}`;
    const human = await start({ "profile.tsx": page("flex p-4") });
    const { use } = await agent();
    const { task } = await delegate(human);
    const path = "profile.tsx";
    const change = async (more: object) => {
      const { revision } = await use("studio_read", { path });
      const commands = [{ type: "class", id: "h0", ...more }];
      return use("studio_edit", { path, revision, commands });
    };
    const draft = () => current(human, task.id).drafts[0]?.source;
    await change({ add: ["shadow-md"] });
    await change({ add: ["p-6"], remove: ["p-4"] });
    await vi.waitFor(() => expect(draft()).toBe(page("flex p-6 shadow-md")));
    const { revision } = await use("studio_read", { path });
    await change({ add: ["flex"], remove: ["p-4"] });
    expect((await use("studio_read", { path })).revision).toBe(revision);
    // The whole list still works.
    await change({ type: "set", name: "className", value: "grid" });
    await vi.waitFor(() => expect(draft()).toBe(page("grid")));

    const code = await change({ id: "h1", add: ["shadow-md"] });
    expect(code.error.message).toContain(
      "`className` of h1 is set by code: `styles.title`",
    );
    const two = await change({ add: ["p-4 m-4"] });
    expect(two.error.details.reason).toBe("invalid_value");
    expect(two.error.message).toContain("class");
  });

  it("says after a refusal what to do", async () => {
    const source = `import { Stack, Text, Icon } from "@lesomnus/nox";
import styles from "./card.module.css";
export function ProfileCard({ wide }: { wide: boolean }) {
  return (
    <Stack gap={wide ? 8 : 4}>
      {["a", "b"].map((name) => (
        <Text key={name}>Row</Text>
      ))}
      <Icon name="add" className={styles.card} />
    </Stack>
  );
}
`;
    const css = ".card {\n  color: red;\n}\n.card:hover {\n  color: blue;\n}\n";
    const human = await start({
      "profile.tsx": source,
      "card.module.css": css,
    });
    const { use } = await agent();
    const { task } = await delegate(human);
    const refuse = async (path: string, command: object) => {
      const { revision } = await use("studio_read", { path });
      const edit = { path, revision, commands: [command] };
      return (await use("studio_edit", edit)).error.message as string;
    };
    const screen = "profile.tsx";
    const set = { type: "set", id: "n0", name: "variant", value: "muted" };
    const unknown = await refuse(screen, set);
    expect(unknown).toContain("n0 is Stack, which has no property `variant`");
    // Also what nobody has set.
    expect(unknown).toContain("`gap`");
    expect(unknown).toContain("`direction`");
    const align = { ...set, name: "align", value: "middle" };
    expect(await refuse(screen, align)).toBe(
      '`align` of Stack takes one of "start", "center", "end", "stretch", "baseline".',
    );
    const padding = { ...set, name: "padding", value: "huge" };
    expect(await refuse(screen, padding)).toMatch(/number of px.*"md"/);
    const insert = { type: "insert", id: "n0", name: "Buton" };
    expect(await refuse(screen, insert)).toContain(
      "There is no component called Buton. Did you mean Button",
    );
    const command = await refuse(screen, { type: "recolor", id: "n0" });
    expect(command).toContain("There is no command `recolor`.");
    expect(command).toMatch(/ set, unset, .* insert_jsx,/);
    const shared = { type: "set", id: "n1", name: "content", value: "Line" };
    expect(await refuse(screen, shared)).toContain('add "scope": "template"');
    expect(await refuse(screen, { ...set, name: "gap", value: 8 })).toContain(
      "`gap` of n0 is set by code: `wide ? 8 : 4`. Change it with `set_attribute`",
    );
    const needed = { type: "unset", id: "n2", name: "name" };
    expect(await refuse(screen, needed)).toContain("Icon needs `name`");

    const asked = use("studio_request_scope", {
      reason: "The color.",
      targets: [{ path: "card.module.css" }],
    });
    await vi.waitFor(() =>
      expect(current(human, task.id).expansion).toBeTruthy(),
    );
    await approveScope(human, current(human, task.id));
    await asked;
    const path = "card.module.css";
    const rule = { type: "set", id: "r1", name: "color", value: "green" };
    expect(await refuse(path, rule)).toContain(
      "`.card:hover` cannot be changed: A rule for :hover.",
    );
    const camel = { ...rule, id: "r0", name: "borderRadius" };
    expect(await refuse(path, camel)).toContain("use `border-radius`");
    expect(await refuse(path, { type: "duplicate", id: "r0" })).toContain(
      "only takes `set` and `unset` of its declarations, `remove`",
    );
    const { error } = await use("studio_screenshot", { path });
    expect(error.message).toContain("Name the .tsx file");
  });

  it("answers without a change", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human, {}, "Link to our address");
    const { error } = await use("studio_commit");
    expect(error.code).toBe("nothing_changed");
    expect(error.message).toContain("`note`");
    const note = "What is the address?";
    expect((await use("studio_commit", { note })).result).toBe("answered");
    await vi.waitFor(() =>
      expect(current(human, task.id)).toMatchObject({
        state: "rolled_back",
        reason: "answered",
        note,
      }),
    );
  });

  it("goes on when the person asks for more on a draft in review", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human, {}, "More room");
    const path = "profile.tsx";
    const set = async (value: number) => {
      const { revision } = await use("studio_read", { path });
      const commands = [{ type: "set", id: "n0", name: "gap", value }];
      expect(
        (await use("studio_edit", { path, revision, commands })).error,
      ).toBeUndefined();
    };
    await set(16);
    await use("studio_commit", { note: "16" });
    await vi.waitFor(() =>
      expect(current(human, task.id).state).toBe("submitted"),
    );
    const waiting = use("studio_task", { wait_seconds: 20 });
    const now = current(human, task.id);
    await askForMore(human, now, "Even more room", "What was found");
    const view = await waiting;
    expect(view).toMatchObject({
      task: task.id,
      request: "More room",
      asked_since: ["Even more room"],
      context: "What was found",
    });
    expect(view.state).toContain("asks for more");
    await set(32);
    expect((await use("studio_commit", { note: "32" })).result).toBe(
      "submitted",
    );
    await vi.waitFor(() =>
      expect(current(human, task.id)).toMatchObject({
        state: "submitted",
        asked: false,
        note: "32",
      }),
    );
    // An answer needs no other edit.
    await askForMore(human, current(human, task.id), "Is that all?");
    expect(await use("studio_task")).not.toHaveProperty("context");
    await use("studio_commit", { note: "Yes." });
    await vi.waitFor(() =>
      expect(current(human, task.id)).toMatchObject({
        asked: false,
        note: "Yes.",
      }),
    );
    const { seq } = await commitTask(human, current(human, task.id));
    await human.reached(seq);
    expect(workspace.read(path)).toContain("gap={32}");
  });

  it("adds declarations to the file itself", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human);
    const path = "profile.tsx";
    const { revision } = await use("studio_read", { path });
    const commands = [
      { type: "add_const", code: 'const ROLES = ["Designer"];' },
      {
        type: "insert_jsx",
        id: "n0",
        code: "<Text>One</Text>\n<Text>Two</Text>",
      },
    ];
    const edit = { path, revision, commands };
    const { error } = await use("studio_edit", edit);
    expect(error.message).toContain("Ask with studio_request_scope");
    const asked = use("studio_request_scope", {
      reason: "A list.",
      targets: [{ path }],
    });
    const open = () => human.state!.tasks.find((t) => t.id === task.id)!;
    await vi.waitFor(() => expect(open().expansion).toBeTruthy());
    await approveScope(human, open());
    await asked;
    expect((await use("studio_edit", edit)).error).toBeUndefined();
    const { source } = await use("studio_read", { path, include: ["source"] });
    expect(source).toContain('nox";\n\nconst ROLES = ["Designer"];\n\nexport');
    expect(source).toContain("<Text>One</Text>\n      <Text>Two</Text>");
  });

  it("reads the parts of a style sheet that it has", async () => {
    const path = "card.module.css";
    const human = await start({ [path]: ".card {\n  color: red;\n}\n" });
    const { use } = await agent();
    const { task } = await delegate(human);
    const targets = [{ path }];
    const asked = use("studio_request_scope", { reason: "A rule.", targets });
    const open = () => human.state!.tasks.find((t) => t.id === task.id)!;
    await vi.waitFor(() => expect(open().expansion).toBeTruthy());
    await approveScope(human, open());
    await asked;
    const read = await use("studio_read", {
      path,
      include: ["source", "outline", "ranges"],
    });
    expect(read.error).toBeUndefined();
    expect(read).toMatchObject({ ranges: [], outline: [] });
    expect(read.source).toContain(".card");
  });

  it("changes a rule inside a media query", async () => {
    const path = "card.module.css";
    const css = `.card {
  padding: 8px;
}
@media (min-width: 768px) {
  .card {
    padding: 32px;
  }
  .card:hover {
    padding: 33px;
  }
}
`;
    const human = await start({ [path]: css });
    const { use } = await agent();
    const { task } = await delegate(human);
    const targets = [{ path }];
    const asked = use("studio_request_scope", { reason: "A rule.", targets });
    const open = () => human.state!.tasks.find((t) => t.id === task.id)!;
    await vi.waitFor(() => expect(open().expansion).toBeTruthy());
    await approveScope(human, open());
    await asked;
    const { revision, layers } = await use("studio_read", {
      path,
      include: ["layers"],
    });
    const condition = "@media (min-width: 768px)";
    expect(layers[0].condition).toBeUndefined();
    expect(layers[2]).toMatchObject({ name: ".card", condition });
    expect(layers[3].locked).toBe("A rule for :hover");
    const set = { type: "set", id: "r2", name: "padding", value: 40 };
    const edited = await use("studio_edit", {
      ...{ path, revision, commands: [set] },
    });
    expect(edited.error).toBeUndefined();
    const { source } = await use("studio_read", { path, include: ["source"] });
    const changed = css.replace("32px", "40px");
    expect(source).toBe(changed);

    // One that is not there yet.
    const rule = { type: "rule", id: ".card", query: "(max-width: 640px)" };
    const made = await use("studio_edit", {
      ...{ path, revision: edited.revision },
      commands: [{ ...rule, name: "padding", value: 4 }],
    });
    expect(made.error).toBeUndefined();
    const after = await use("studio_read", { path, include: ["source"] });
    expect(after.source).toBe(
      `${changed}
@media (max-width: 640px) {
  .card {
    padding: 4px;
  }
}
`,
    );
  });

  it("starts in the component that the task is about", async () => {
    const source = `import { Stack, Text } from "@lesomnus/nox";
function Card() {
  return <Text>Card text</Text>;
}
export default function Screen() {
  return (
    <Stack>
      <Card />
    </Stack>
  );
}
`;
    const human = await start({ "profile.tsx": source });
    const { use } = await agent();
    const { document } = await human.call("document.open", {
      path: "profile.tsx",
    });
    const scope = defaultScope({ document: document.id, component: "Card" });
    const actor = await session(human);
    await delegateTask(human, { summary: "Another text", actor, scope });
    const path = "profile.tsx";
    const { revision, layers } = await use("studio_read", { path });
    expect(layers).toEqual(["n0 Text :3"]);
    const text = { type: "set", id: "n0", name: "content", value: "New" };
    const edited = await use("studio_edit", {
      path,
      revision,
      commands: [text],
    });
    expect(edited.error).toBeUndefined();
  });

  it("adds a follow button in one task, which one undo takes back", async () => {
    const human = await start();
    const { use } = await agent();
    expect((await use("studio_task")).error.code).toBe("no_task");
    const waiting = use("studio_task", { wait_seconds: 20 });
    const { document, task } = await delegate(human);
    await publishSelection(human, {
      document: document.id,
      revision: document.revision,
      node: "n1",
      others: ["n2"],
    });
    expect(await waiting).toMatchObject({
      task: task.id,
      request: "Add a follow button",
      may_change: {
        targets: [{ path: "profile.tsx", components: ["ProfileCard"] }],
        code: ["jsx", "logic"],
        imports: ["@lesomnus/nox", "react"],
      },
    });
    const { selections } = await use("studio_selection");
    expect(selections).toEqual([
      expect.objectContaining({
        path: "profile.tsx",
        node: "n1",
        name: "Text",
        component: "ProfileCard",
        tag: "<Text>",
        of_my_task: true,
        others: [expect.objectContaining({ node: "n2", name: "Text" })],
      }),
    ]);

    const path = "profile.tsx";
    const read = await use("studio_read", {
      path,
      include: ["source", "layers", "outline", "ranges"],
    });
    expect(read.source).toBe(PROFILE);
    expect(read.layers.slice(0, 2)).toEqual([
      expect.stringMatching(/^n0 Stack :\d+$/),
      expect.stringMatching(/^ {2}n1 Text :\d+$/),
    ]);
    // An element is replaced by its node ID, and the source is there once.
    expect(read.ranges.join("\n")).toMatch(
      /^\w{16} declaration ProfileCard :/m,
    );
    expect(read.ranges.join("\n")).not.toContain("element");
    expect(JSON.stringify(read.ranges)).not.toContain("<Text");
    expect(JSON.stringify(read)).not.toContain(workspace.root);
    const edit = { path, revision: read.revision, commands: FOLLOW };
    const checked = await use("studio_edit", { ...edit, dry_run: true });
    expect(checked.valid).toBe(true);
    expect(human.state!.tasks[0].step).toBe(0);

    const edited = await use("studio_edit", edit);
    expect(edited.changed.symbolsChanged).toHaveLength(3);
    expect(edited.layers).toEqual([
      expect.objectContaining({ name: "Button", new: true }),
    ]);
    expect(edited.note).toContain("does not run");
    // The answer was lost and the agent sends the call again.
    const again = await use("studio_edit", edit);
    expect(again).toEqual(edited);
    expect((await use("studio_task")).code_may_run).toContain("waiting");
    const shown = await use("studio_preview");
    expect(shown.files[0].shows_your_draft).toBe(false);

    // Another file is out of reach until the person says yes.
    const other = await use("studio_read", { path: "other.tsx" });
    expect(other.in_my_task).toBe(false);
    const rename = {
      path: "other.tsx",
      revision: other.revision,
      commands: [
        {
          type: "replace_declaration",
          symbol: "title",
          code: 'const title = "Profile";',
        },
      ],
    };
    const refused = await use("studio_edit", rename);
    expect(refused.error.code).toBe("out_of_scope");
    expect(refused.error.details).toEqual({ path: "other.tsx", index: 0 });
    const ask = {
      reason: "The title should match",
      targets: [{ path: "other.tsx" }],
    };
    const wait = async (answer: typeof approveScope) => {
      await vi.waitFor(
        () => expect(current(human, task.id).expansion).toBeTruthy(),
        { timeout: 5000 },
      );
      expect(current(human, task.id).expansion!.reason).toBe(ask.reason);
      await answer(human, current(human, task.id));
    };
    const denied = use("studio_request_scope", ask);
    await wait(denyScope);
    expect((await denied).answer).toBe("denied");
    expect((await use("studio_edit", rename)).error.code).toBe("out_of_scope");
    // Nobody is asked the same twice.
    expect((await use("studio_request_scope", ask)).answer).toBe("denied");
    expect(current(human, task.id).expansion).toBeNull();
    ask.reason = "The title is the point of the request";
    // It gives up waiting, and hears the answer later.
    const asked = { ...ask, wait_seconds: 0 };
    expect((await use("studio_request_scope", asked)).answer).toBe("none yet");
    await wait(approveScope);
    const approved = use("studio_request_scope", ask);
    expect((await approved).may_change.targets).toContainEqual({
      path: "other.tsx",
      whole_file: true,
    });
    expect((await use("studio_edit", rename)).error).toBeUndefined();

    const done = await use("studio_commit", { note: "Added a follow button." });
    expect(done.result).toBe("submitted");
    expect(await use("studio_commit")).toEqual(done);
    expect(workspace.read(path)).toBe(PROFILE);
    await vi.waitFor(() =>
      expect(current(human, task.id).state).toBe("submitted"),
    );
    const submitted = current(human, task.id);
    expect(submitted).toMatchObject({
      note: "Added a follow button.",
      execution: "pending",
      step: 2,
    });
    const { documents, seq } = await commitTask(human, submitted);
    expect(documents).toHaveLength(2);
    await human.reached(seq);
    const saved = workspace.read(path);
    expect(saved).toContain("const toggleFollow");
    expect(workspace.read("other.tsx")).toContain('"Profile"');
    expect((await use("studio_task")).last_task.state).toBe("committed");

    // Both files are the person's again, and the prompt was one step.
    const leases = Object.values(human.state!.leases);
    expect(leases.map((l) => l.owner)).toEqual([human.session, human.session]);
    const grants = leases.map(({ document, token }) => ({ document, token }));
    await human.call("history.undo", { leases: grants });
    expect(workspace.read(path)).toBe(PROFILE);
    expect(workspace.read("other.tsx")).toContain('"Other"');
    await human.call("history.redo", { leases: grants });
    expect(workspace.read(path)).toBe(saved);
  });

  it("cannot answer the questions that are for a person", async () => {
    const human = await start();
    const { client, use } = await agent();
    const { task } = await delegate(human, { imports: [] });
    const read = await use("studio_read", { path: "profile.tsx" });
    const edit = { path: "profile.tsx", revision: read.revision };
    const refused = await use("studio_edit", { ...edit, commands: FOLLOW });
    expect(refused.error.code).toBe("import_denied");
    // The same call works once the scope allows it.
    const asked = use("studio_request_scope", {
      reason: "For the button",
      imports: ["react", "@lesomnus/nox"],
    });
    await vi.waitFor(
      () => expect(current(human, task.id).expansion).toBeTruthy(),
      { timeout: 5000 },
    );
    await approveScope(human, current(human, task.id));
    expect((await asked).answer).toBe("approved");
    const edited = await use("studio_edit", { ...edit, commands: FOLLOW });
    expect(edited.error).toBeUndefined();
    const { tools } = await client.listTools();
    expect(tools.some((t) => /approve|resolve|write/.test(t.name))).toBe(false);
    const { agentToken, url } = workspace.server.current!;
    const reply = await fetch(url + "/v1/rpc", {
      method: "POST",
      headers: {
        authorization: `Bearer ${agentToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        requestId: "x",
        op: "session.open",
        params: { kind: "human", label: "me" },
      }),
    });
    expect(reply.status).toBe(403);
    // After the answer the draft runs.
    await approveExecution(human, current(human, task.id));
    expect((await use("studio_preview")).files[0].shows_your_draft).toBe(true);
  });

  it("applies an edit once, also when the draft came back to an earlier state", async () => {
    const human = await start();
    const { use } = await agent();
    const { task } = await delegate(human);
    const { revision } = await use("studio_read", { path: "profile.tsx" });
    const gap = (revision: string, value: number) => ({
      path: "profile.tsx",
      revision,
      commands: [{ type: "set", id: "n0", name: "gap", value }],
    });
    const [first, copy] = await Promise.all([
      use("studio_edit", gap(revision, 12)),
      use("studio_edit", gap(revision, 12)),
    ]);
    expect(copy).toEqual(first);
    const back = await use("studio_edit", gap(first.revision, 8));
    expect(back.revision).toBe(revision);
    await use("studio_edit", gap(revision, 12));
    await human.reached((await human.call("state.read", {})).seq);
    expect(current(human, task.id).step).toBe(3);
    expect(current(human, task.id).drafts[0].source).toContain("gap={12}");
    const late = await use("studio_edit", gap(back.revision + "0", 9));
    expect(late.error.code).toBe("revision_conflict");
  });

  it("gives the file back when the agent goes away in the middle", async () => {
    const human = await start();
    const { client, use } = await agent();
    const { document, task } = await delegate(human);
    const { revision } = await use("studio_read", { path: "profile.tsx" });
    const edit = { path: "profile.tsx", revision, commands: FOLLOW };
    await use("studio_edit", edit);
    await client.close();
    await vi.waitFor(
      () => expect(current(human, task.id).state).toBe("cancelled"),
      { timeout: 10_000 },
    );
    expect(current(human, task.id).reason).toBe("session_closed");
    expect(human.state!.leases[document.id].owner).toBe(human.session);
    expect(workspace.read("profile.tsx")).toBe(PROFILE);
  });

  it("explains how to start Studio when there is none", async () => {
    await start();
    await workspace.server.stop();
    expect(existsSync(join(workspace.stateDir, "agent.json"))).toBe(false);
    const { use } = await agent();
    const { error } = await use("studio_task");
    expect(error.code).toBe("studio_not_running");
    expect(error.message).toContain("npm run dev:studio");
    const config = execFileSync(process.execPath, [launcher, "--config"]);
    expect(JSON.parse(String(config)).mcpServers["nox-studio"].args).toEqual([
      launcher,
      "--root",
      resolve(launcher, "../../../.."),
    ]);
  });
});
