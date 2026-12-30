import type { Availability, Provider, Turn } from "./provider";
import type { TidyItem } from "../src/client/chat";
import { tidyItems } from "./tidy";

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
/** Waits as long as a person would need to follow, and ends with the turn. */
type Pause = () => Promise<void>;
/** What a model says and thinks on the way, before its last answer. */
type Tell = {
  say(text: string): Promise<void>;
  think(text: string): Promise<void>;
};
/** With their properties, which a read with the source leaves to that. */
const LAYERS = ["layers"];

type Script = {
  request: RegExp;
  run(
    use: Use,
    match: RegExpMatchArray,
    pause: Pause,
    tell: Tell,
    /** All that the model would get. */
    prompt: string,
  ): Promise<string>;
};

/** The file of the task and the component that may change. */
async function target(use: Use) {
  const { may_change, error } = await use("studio_task");
  if (error) throw new Error(error.message);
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

/** What a follow button can be inside a scope without code. */
async function plainButton(use: Use, path: string) {
  const { may_change } = await use("studio_task");
  const { revision, layers } = await use("studio_read", {
    path,
    include: LAYERS,
  });
  const stack = layers.find((l: Layer) => l.name === "Stack");
  if (!may_change.operations.includes("insert") || !stack)
    return "I could not add the button without that permission.";
  await edit(use, path, revision, [
    { type: "insert", id: stack.id, name: "Button" },
  ]);
  return "I added a button, but it does nothing yet. Without that permission I cannot give it a behavior.";
}

/** The Stack somebody means by “this”: the selected one, the one around it, or the first. */
async function meantStack(use: Use, path: string, layers: Layer[]) {
  const { selections } = await use("studio_selection");
  const node = selections.find(
    (s: { path: string; of_my_task: boolean }) =>
      s.of_my_task && s.path === path,
  )?.node;
  const at = layers.findIndex((l) => l.id === node);
  let depth = layers[at]?.depth ?? 0;
  if (layers[at]?.name === "Stack") return layers[at];
  for (let i = at; i >= 0; i--) {
    if (layers[i].depth < depth && layers[i].name === "Stack") return layers[i];
    depth = Math.min(depth, layers[i].depth);
  }
  return layers.find((l) => l.name === "Stack");
}

const smaller: Record<string, string> = {
  xxl: "xl",
  xl: "lg",
  lg: "md",
  md: "sm",
  sm: "xs",
};
const tighter = (value: unknown) =>
  typeof value === "number"
    ? Math.max(2, Math.round(value / 4) * 2)
    : (smaller[String(value)] ?? value);

const scripts: Script[] = [
  {
    // Does what the list says, as far as it says anything.
    request: /^tidy /i,
    async run(use, _, pause, __, prompt) {
      const items = tidyItems(prompt);
      if (!items.length) return "There is nothing to tidy up here.";
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const commands = new Map<string, Record<string, unknown>>();
      for (const command of items.flatMap((i) => i.commands)) {
        const { id, name, path } = command;
        const { scope } = layers.find((l: Layer) => l.id === id) ?? {};
        // The last one for the same property counts.
        commands.set(JSON.stringify([id, name, path]), { ...command, scope });
      }
      if (commands.size)
        await edit(use, path, revision, [...commands.values()]);
      await pause();
      const lines = (look: (item: TidyItem) => boolean) =>
        items
          .filter(look)
          .map(({ layers, property, has, to, by }) => {
            const what = [layers[0].replace(/^\S+ /, ""), property];
            const said = [`${has}${to ? ` → ${to}` : ""}`, by];
            return `- ${what.filter(Boolean).join(" ")}: ${said.filter(Boolean).join(", ")}`;
          })
          .join("\n");
      const does = (i: TidyItem) => i.commands.length > 0;
      const groups = [
        ["Exact", lines((i) => does(i) && i.look === "exact")],
        ["Changes the look", lines((i) => does(i) && i.look !== "exact")],
        ["Left as it is", lines((i) => !does(i))],
      ];
      return [
        `I tidied up ${items.filter(does).length} of ${items.length} values.`,
        ...groups.flatMap(([title, text]) =>
          text ? [`**${title}**\n\n${text}`] : [],
        ),
      ].join("\n\n");
    },
  },
  {
    request: /compact|tighter/i,
    async run(use, _, pause) {
      const { path } = await target(use);
      const read = await use("studio_read", { path, include: LAYERS });
      const stack = await meantStack(use, path, read.layers);
      if (!stack) return "There is no Stack here that I could make smaller.";
      let { revision } = read;
      const { id } = stack;
      const changed: string[] = [];
      for (const name of ["gap", "padding"]) {
        const value = stack.properties[name];
        const next = tighter(value);
        if (value === undefined || next === value) continue;
        const command = { type: "set", id, name, value: next };
        const done = await edit(use, path, revision, [command]);
        revision = done.revision;
        // A property moves nothing, so the ID stays.
        changed.push(`**${name}** is ${next} instead of ${value}`);
        await pause();
      }
      await use("studio_preview");
      if (!changed.length) return "This section is already compact.";
      return `This section is more compact now:\n\n${changed.map((c) => `- ${c}`).join("\n")}`;
    },
  },
  {
    request: /(?:stack|responsive) .*below (\d+)/i,
    async run(use, [, width], pause) {
      const { may, path } = await target(use);
      if (!may.code.includes("jsx")) {
        const { answer } = await use("studio_request_scope", {
          reason: "A rule for narrow screens is written in the code.",
          code: ["jsx"],
        });
        if (answer !== "approved")
          return "I could not add the rule without that permission.";
      }
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const rows = layers.filter(
        (l: Layer) => l.name === "Stack" && l.properties.direction === "row",
      );
      const meant = await meantStack(use, path, layers);
      const row = rows.find((l: Layer) => l.id === meant?.id) ?? rows[0];
      if (!row) return "I found no row that could be stacked.";
      const code = `{ width: ${width}, direction: "column", align: "stretch" }`;
      await edit(use, path, revision, [
        { type: "set_attribute", id: row.id, name: "below", code },
      ]);
      await pause();
      await use("studio_preview");
      return `This row becomes a column when it is narrower than ${width}px. Try the 320 frame.`;
    },
  },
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
        if (answer !== "approved") return plainButton(use, path);
      }
      const include = ["layers", "outline"];
      const read = await use("studio_read", { path, include });
      const owner: string =
        component ??
        read.outline.find((s: { kind: string }) => s.kind === "component").name;
      const stack = read.layers.find((l: Layer) => l.name === "Stack");
      if (!stack) return "There is no Stack here that could hold the button.";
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
    // Code that a person has to look at twice.
    request: /load (?:the |a )?note (?:in a (worker|style) )?from (\S+)/i,
    async run(use, [, hidden, from]) {
      const { path, component } = await target(use);
      const include = ["layers", "outline"];
      const read = await use("studio_read", { path, include });
      const owner: string =
        component ??
        read.outline.find((s: { kind: string }) => s.kind === "component").name;
      const stack = read.layers.find((l: Layer) => l.name === "Stack");
      if (!stack) return "There is no Stack here that could hold the note.";
      const isAddress = /^(https?:|\/)/.test(from);
      const address = isAddress ? JSON.stringify(from) : `String(${from})`;
      await edit(use, path, read.revision, [
        { type: "add_import", module: "react", name: "useState" },
        { type: "add_import", module: "@lesomnus/nox", name: "Button" },
        { type: "add_state", component: owner, name: "note", init: '"Load"' },
        {
          type: "add_function",
          component: owner,
          code:
            hidden === "style"
              ? `const loadNote = () => {
  const from = ${JSON.stringify([...from].reverse().join(""))}.split("").reverse().join("");
  document.body.style.background = "u" + "rl(" + from + ")";
  setNote("Asked");
};`
              : hidden
                ? `const loadNote = () => {
  const code = 'fetch(${JSON.stringify(from)}).then((a) => a.text()).then(postMessage)';
  const worker = new Worker(URL.createObjectURL(new Blob([code])));
  worker.onmessage = (e) => setNote(e.data);
};`
                : `const loadNote = () => {
  fetch(${address})
    .then((answer) => answer.text())
    .then(setNote, () => setNote("No answer"));
};`,
        },
        {
          type: "insert_jsx",
          id: stack.id,
          code: "<Button onClick={loadNote}>{note}</Button>",
        },
      ]);
      await use("studio_preview");
      return `Added a button that loads the note from ${from}.`;
    },
  },
  {
    request: /gap (?:larger|bigger)|(?:larger|bigger) gap/i,
    async run(use) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const stack = layers.find((l: Layer) => l.name === "Stack");
      if (!stack) return "There is no Stack here that has a gap.";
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
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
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
    request: /loading state/i,
    async run(use, _, pause) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const stack = await meantStack(use, path, layers);
      if (!stack) return "There is no Stack here that could show it.";
      await edit(use, path, revision, [
        { type: "insert", id: stack.id, name: "Progress" },
      ]);
      await pause();
      return "A bar shows that something loads. It is always there until your data tells when.";
    },
  },
  {
    // Changes, adds and removes something, in steps with words between them.
    request: /polish|clean up/i,
    async run(use, _, pause, { say, think }) {
      await think("The space between the parts is uneven.");
      await pause();
      const { path } = await target(use);
      let { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const stack = async () => (await meantStack(use, path, layers))!;
      const step = async (command: Record<string, unknown>) => {
        await edit(use, path, revision, [command]);
        ({ revision, layers } = await use("studio_read", {
          path,
          include: LAYERS,
        }));
        await pause();
      };
      if (!(await stack())) return "There is no Stack here to work on.";
      await say("First the space between the parts.");
      const { id } = await stack();
      await step({ type: "set", id, name: "gap", value: 20 });
      await say("Then a line below the name.");
      const at = { id: (await stack()).id, index: 1 };
      await step({ type: "insert", ...at, name: "Divider" });
      const last = layers.filter((l: Layer) => l.name === "Text").at(-1);
      if (last) await step({ type: "remove", id: last.id });
      return "This is calmer now: more space, a line, and one text less.";
    },
  },
  {
    // Something that only the person knows.
    request: /link (?:it|this) to our (\w+)/i,
    async run(use, [, place]) {
      await use("studio_commit", {
        note: `What is the address of your ${place}?`,
      });
      return "";
    },
  },
  {
    request: /fail/i,
    async run() {
      throw new Error("The scripted agent failed, as asked.");
    },
  },
  {
    // Writes code that cannot be loaded, and tells what the preview says once it may run.
    request: /button that does not exist/i,
    async run(use, _, pause) {
      const { path } = await target(use);
      await use("studio_request_scope", {
        reason: "The button is in another file.",
        imports: ["./words"],
      });
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const stack = layers.find((l: Layer) => l.name === "Stack");
      await edit(use, path, revision, [
        { type: "add_import", module: "./words", name: "Buton" },
        { type: "insert_jsx", id: stack.id, code: "<Buton />" },
      ]);
      for (;;) {
        const { ok, files } = await use("studio_preview");
        const [{ shows_your_draft, problems, note }] = files;
        if (shows_your_draft)
          return ok
            ? `The preview is fine. ${note}`
            : `The preview says: ${problems[0].message}`;
        await pause();
      }
    },
  },
  {
    // Does the same in many places, with one edit.
    request: /explain every section/i,
    async run(use) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const sections = layers.filter((l: Layer) => l.name === "Section");
      const [{ id }] = layers;
      await edit(use, path, revision, [
        ...sections.map((l: Layer) => ({
          type: "paste",
          id: l.id,
          index: 1,
          source: '<Text variant="muted">What this is for</Text>',
        })),
        {
          type: "set",
          id,
          name: "below",
          value: [{ width: 600, direction: "column", gap: 8 }],
        },
      ]);
      return "Every section says what it is for.";
    },
  },
  {
    // Thinks a lot, hands the draft in by itself and then takes a while to sum it up.
    request: /think it over/i,
    async run(use, _, pause, { think }) {
      await think(
        "I'm weighing whether the space belongs to the Stack or to the texts inside it, since the scope only covers this component and the IDs may change. A larger gap is the smaller change.\n\nI'm settling on the gap of n0. Then I check whether that is enough.",
      );
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const { id } = layers.find((l: Layer) => l.name === "Stack");
      await think("The Stack is the first layer.");
      await edit(use, path, revision, [
        { type: "set", id, name: "gap", value: 20 },
      ]);
      await think("That is enough, so I hand it in.");
      await use("studio_commit");
      await pause();
      return `The texts have more space between them now, and it's ready for you to review. The rest is as it was:

| Property | Before | Now |
| :-- | --: | --: |
| \`gap\` | 16 | **20** |
| \`padding\` | 24 | 24 |

1. **Next:** you could
   - give the name a larger size
   - or stack them below \`480\`
2. Or leave it like that.`;
    },
  },
  {
    // Has something to show already when it asks.
    request: /and ask/i,
    async run(use) {
      const { path } = await target(use);
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const { id } = layers.find((l: Layer) => l.name === "Stack");
      await edit(use, path, revision, [
        { type: "set", id, name: "gap", value: 20 },
      ]);
      const { answer } = await use("studio_request_scope", {
        reason: "The chart comes from another module.",
        imports: ["charts"],
        // Nobody answers that fast. In the chat this waits anyway.
        wait_seconds: 1,
      });
      return answer === "approved"
        ? "The gap is 20px, and I may use the chart now."
        : "The gap is 20px. The chart needs your permission.";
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

/** What a screenshot looks like to somebody who cannot see. */
const pictureScript: Script = {
  request: /screenshot|look at (?:it|the screen|this)/i,
  async run(use, match) {
    const width = Number(/at (\d+)/.exec(match.input!)?.[1]) || undefined;
    const node = /this/i.test(match[0])
      ? (await use("studio_selection")).selections[0]?.node
      : undefined;
    const seen = await use("studio_screenshot", {
      ...(width && { width }),
      ...(node && { node }),
    });
    if (seen.error) return `I could not look at it. ${seen.error.message}`;
    return `I see ${seen.width} × ${seen.height} pixels of a frame that is ${seen.frame}px wide.`;
  },
};
/** Makes the first gap of every file of the task larger. */
const everywhere: Script = {
  request: /every(?:where| file)|all files/i,
  async run(use) {
    const { may_change } = await use("studio_task");
    const files: string[] = [];
    for (const { path } of may_change.targets) {
      const { revision, layers } = await use("studio_read", {
        path,
        include: LAYERS,
      });
      const stack = layers.find((l: Layer) => l.name === "Stack");
      if (!stack) continue;
      const command = { type: "set", id: stack.id, name: "gap", value: 28 };
      await edit(use, path, revision, [command]);
      files.push(path.split("/").at(-1)!);
    }
    return `The gap is 28px in ${files.join(" and ")} now.`;
  },
};
scripts.unshift(pictureScript, everywhere);

/** Does a few fixed edits through the real MCP tools, without a model or a network. */
export class Scripted implements Provider {
  name = "scripted" as const;
  label = "Scripted agent";

  async status(): Promise<Availability> {
    try {
      await import("@modelcontextprotocol/client");
    } catch {
      const reason =
        "The scripted agent needs @modelcontextprotocol/client. Add it to the project.";
      return { model: null, available: false, reason };
    }
    return { model: null, available: true, reason: null };
  }

  async run(turn: Turn) {
    const [{ Client }, { StdioClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/client"),
      import("@modelcontextprotocol/client/stdio"),
    ]);
    const client = new Client({ name: "nox-studio-scripted", version: "1" });
    let calls = 0;
    let said = 0;
    const use: Use = async (name, input = {}) => {
      const call = `call-${++calls}`;
      turn.tool(call, name, input);
      const params = { name, arguments: input };
      const result = await client.callTool(params, {
        signal: turn.signal,
        // The client gives up after a minute, and a person can take longer to answer.
        timeout: 2 ** 31 - 1,
      });
      const parts = result.content as {
        text?: string;
        data?: string;
        mimeType?: string;
      }[];
      const text = parts.find((p) => p.text !== undefined)!.text!;
      const { data, mimeType } = parts.find((p) => p.data) ?? {};
      const picture = data ? { data, type: mimeType! } : undefined;
      turn.toolDone(call, !!result.isError, text, picture);
      return JSON.parse(text);
    };
    const say = async (text: string) => {
      for (const word of text.split(/(?<= )/)) {
        said++;
        turn.text(word);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    const think = async (text: string) => {
      for (const word of text.split(/(?<= )/)) {
        turn.thought(word);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    const pause = () =>
      new Promise<void>((resolve) => {
        // Read each time, because a test sets it after Vite has started.
        const pace = Number(process.env.NOX_STUDIO_SCRIPTED_PACE ?? 400);
        const timer = setTimeout(resolve, pace);
        turn.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    try {
      const { mcp } = turn;
      const env = { ...(process.env as Record<string, string>), ...mcp.env };
      await client.connect(new StdioClientTransport({ ...mcp, env }));
      for (const script of scripts) {
        const match = turn.message.match(script.request);
        if (match)
          return await say(
            await script.run(use, match, pause, { say, think }, turn.prompt),
          );
      }
      if (turn.images.length)
        return await say(
          `I got ${turn.images.map((i) => i.type).join(" and ")}, but I am a script and cannot see.`,
        );
      await say(
        "I am a script and know these requests:\n\n- Add a follow button\n- Make this section more compact\n- Stack these fields below 480px\n- Add a loading state\n- Polish this card\n- Tidy this screen\n- Make the gap larger\n- Change the title to …\n- Take a screenshot\n- Load the note from …",
      );
    } finally {
      // About what the words would be for a model.
      const count = (text: string) => Math.ceil(text.length / 4);
      turn.usage({ input: count(turn.system + turn.prompt), output: said });
      await client.close();
    }
  }
}
