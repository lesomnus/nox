import type { Availability, Provider, Turn } from "./provider";

type Layer = {
  id: string;
  name: string;
  depth: number;
  properties: Record<string, unknown>;
};
type Use = (
  name: string,
  input?: Record<string, unknown>,
) => Promise<Record<string, any>>;
type Script = {
  request: RegExp;
  run(use: Use, match: RegExpMatchArray): Promise<string>;
};

/** The file of the task and the component that may change. */
async function target(use: Use) {
  const { may_change } = await use("studio_task");
  const { path, components } = may_change.targets[0];
  return { may: may_change, path, component: components?.[0] };
}

async function edit(
  use: Use,
  path: string,
  revision: string,
  commands: unknown[],
) {
  const result = await use("studio_edit", { path, revision, commands });
  if (result.error) throw new Error(result.error.message);
  return result;
}

const scripts: Script[] = [
  {
    request: /follow button/i,
    async run(use) {
      const { may, path, component } = await target(use);
      const wanted = ["react", "@lesomnus/nox"];
      const imports = wanted.filter((m) => !may.imports.includes(m));
      const code = ["jsx", "logic"].filter((k) => !may.code.includes(k));
      if (imports.length || code.length) {
        const { answer } = await use("studio_request_scope", {
          reason: "A follow button needs its own state and a handler.",
          imports,
          code,
        });
        if (answer !== "approved")
          return "I could not add the button without that permission.";
      }
      const include = ["layers", "outline"];
      const read = await use("studio_read", { path, include });
      const owner: string =
        component ??
        read.outline.find((s: { kind: string }) => s.kind === "component").name;
      const stack = read.layers.find((l: Layer) => l.name === "Stack");
      await edit(use, path, read.revision, [
        { type: "add_import", module: "react", name: "useState" },
        { type: "add_import", module: "@lesomnus/nox", name: "Button" },
        {
          type: "add_state",
          component: owner,
          name: "following",
          init: "false",
        },
        {
          type: "add_function",
          component: owner,
          code: "const toggleFollow = () => {\n  setFollowing((value) => !value);\n};",
        },
        {
          type: "insert_jsx",
          id: stack.id,
          code: '<Button onClick={toggleFollow}>\n  {following ? "Following" : "Follow"}\n</Button>',
        },
      ]);
      await use("studio_preview");
      return `Added a follow button to ${owner}. It remembers whether it was pressed.`;
    },
  },
  {
    request: /gap (?:larger|bigger)|(?:larger|bigger) gap/i,
    async run(use) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", { path });
      const stack = layers.find((l: Layer) => l.name === "Stack");
      const { gap } = stack.properties;
      const value = (typeof gap === "number" ? gap : 8) + 8;
      const command = { type: "set", id: stack.id, name: "gap", value };
      await edit(use, path, revision, [command]);
      return `The gap is ${value}px now.`;
    },
  },
  {
    request: /change the title(?: text)? to ["“]?(.+?)["”]?\.?$/i,
    async run(use, [, value]) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", { path });
      const title = layers.find(
        (l: Layer) => l.name === "Text" && "content" in l.properties,
      );
      if (!title) return "I found no text I could change.";
      const command = { type: "set", id: title.id, name: "content", value };
      await edit(use, path, revision, [command]);
      return `The title says “${value}” now.`;
    },
  },
  {
    request: /fail/i,
    async run() {
      throw new Error("The scripted agent failed, as asked.");
    },
  },
  {
    request: /wait/i,
    async run(use) {
      await use("studio_request_scope", { reason: "Waiting.", imports: ["x"] });
      return "Done waiting.";
    },
  },
];

/** Does a few fixed edits through the real MCP tools, without a model or a network. */
export class Scripted implements Provider {
  name = "scripted" as const;
  label = "Scripted agent";

  async status(): Promise<Availability> {
    return { model: null, available: true, reason: null };
  }

  async run(turn: Turn) {
    const [{ Client }, { StdioClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/client"),
      import("@modelcontextprotocol/client/stdio"),
    ]);
    const client = new Client({ name: "nox-studio-scripted", version: "1" });
    let calls = 0;
    const use: Use = async (name, input = {}) => {
      const call = `call-${++calls}`;
      turn.tool(call, name, input);
      const params = { name, arguments: input };
      const result = await client.callTool(params, { signal: turn.signal });
      const [first] = result.content as { text: string }[];
      turn.toolDone(call, !!result.isError, first.text);
      return JSON.parse(first.text);
    };
    const say = async (text: string) => {
      for (const word of text.split(/(?<= )/)) {
        turn.text(word);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    try {
      const { mcp } = turn;
      const env = { ...(process.env as Record<string, string>), ...mcp.env };
      await client.connect(new StdioClientTransport({ ...mcp, env }));
      for (const script of scripts) {
        const match = turn.message.match(script.request);
        if (match) return await say(await script.run(use, match));
      }
      await say(
        "I am a script and know three requests: “add a follow button”, “make the gap larger” and “change the title to …”.",
      );
    } finally {
      await client.close();
    }
  }
}
