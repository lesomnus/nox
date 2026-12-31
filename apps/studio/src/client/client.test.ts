// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { EditServer } from "../../vite/edit-server";
import { StudioClient, type KeyStore } from "./client";
import { Links } from "./links";
import { StudioError, type EditCommand } from "./protocol";
import { EditSession } from "./session";
import { reduce } from "./state";

const SCREEN = `import { Stack, Text } from "@lesomnus/nox";

export default function Screen() {
  return (
    <Stack gap={8}>
      <Text>하나 🎨</Text>
      <Text variant="muted">Two</Text>
      <Text>Three</Text>
    </Stack>
  );
}
`;

describe("links", () => {
  it("follows nodes over several edits and stops at unknown revisions", () => {
    const links = new Links();
    links.add("a", "b", [
      { from: "n1", to: "n2" },
      { from: "n2", to: "n1" },
      { from: "n3", to: null },
    ]);
    links.add("b", "c", [{ from: "n2", to: "n5" }]);
    links.add("c", "a", [{ from: "n5", to: "n1" }]);
    expect(links.path("a", "c")!("n1")).toBe("n5");
    expect(links.path("a", "c")!("n3")).toBeNull();
    expect(links.path("a", "a")!("n1")).toBe("n1");
    expect(links.path("a", "x")).toBeUndefined();
  });

  it("goes from one position of a drag to another over their base", () => {
    const links = new Links();
    links.add("base", "one", [
      { from: "n1", to: "n2" },
      { from: "n2", to: "n1" },
    ]);
    links.add("base", "two", [
      { from: "n1", to: "n3" },
      { from: "n2", to: null },
    ]);
    expect(links.path("one", "two")).toBeUndefined();
    expect(links.between("one", "two")!("n2")).toBe("n3");
    expect(links.between("one", "two")!("n1")).toBeNull();
  });
});

describe("state", () => {
  it("asks for a new snapshot when an event is missing", () => {
    const state = reduce(undefined, {
      type: "snapshot",
      epoch: "e",
      seq: 4,
      state: {
        sessions: [],
        documents: [],
        leases: [],
        tasks: [],
        history: { entries: [], undo: {}, redo: {}, lost: [] },
        diagnostics: [],
        selections: [],
        policy: { execution: "ask" as const },
        recovery: null,
      },
    });
    const event = {
      type: "event",
      epoch: "e",
      event: "document.deleted",
      data: { document: "d" },
    } as const;
    expect(reduce(state, { ...event, seq: 5 })?.seq).toBe(5);
    expect(reduce(state, { ...event, seq: 6 })).toBeUndefined();
    expect(reduce(state, { ...event, seq: 5, epoch: "f" })).toBeUndefined();
  });
});

// CI runs these in the job that has the Rust toolchain.
describe.skipIf(process.env.NOX_SKIP_STUDIO_SERVER)("edit session", () => {
  let server: EditServer;
  let root: string;
  let file: string;
  const clients: StudioClient[] = [];
  const problems: string[] = [];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "nox-client-"));
    writeFileSync(join(root, "warmup.tsx"), "");
    const log = {
      info: () => {},
      error: (text: string) => void problems.push(text),
    };
    server = await EditServer.start({ root, log });
  }, 600_000);
  afterAll(async () => {
    await server?.stop();
    rmSync(root, { recursive: true, force: true });
  });

  let count = 0;
  beforeEach(async () => {
    file = `screen-${++count}.tsx`;
    writeFileSync(join(root, file), SCREEN);
    return async () => {
      for (const client of clients.splice(0)) await client.close({ end: true });
    };
  });
  const read = () => readFileSync(join(root, file), "utf8");

  function connect(
    options: {
      fetch?: typeof fetch;
      store?: KeyStore;
      leaves?: () => boolean;
    } = {},
  ) {
    const client = new StudioClient({
      url: () => server.current?.url ?? "http://127.0.0.1:0",
      token: () => server.current!.token,
      label: "test",
      ...options,
    });
    clients.push(client);
    return client;
  }
  const open = (options?: Parameters<typeof connect>[0]) =>
    EditSession.open(connect(options), file);
  const until = (check: () => unknown) =>
    vi.waitFor(() => expect(check()).toBeTruthy(), { timeout: 5000 });
  const failure = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (e) => e,
    );
    expect(error).toBeInstanceOf(StudioError);
    return error as StudioError;
  };

  /** Holds the answers to an operation until `release`. The server has done the work by then. */
  function delaying(op: string) {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let answered = () => {};
    const done = new Promise<void>((resolve) => (answered = resolve));
    const delayed: typeof fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (JSON.parse(String(init?.body)).op === op) {
        answered();
        await gate;
      }
      return response;
    };
    return { fetch: delayed, release, done };
  }

  it("saves one-shot edits as one step each and undoes them", async () => {
    const edit = await open();
    const { model, revision, canUndo } = edit.getState();
    expect(model.layers.map((l) => l.name)).toEqual([
      "Stack",
      "Text",
      "Text",
      "Text",
    ]);
    expect(canUndo).toBe(false);
    const done = await edit.set("n0", "gap", 12);
    expect(read()).toBe(SCREEN.replace("gap={8}", "gap={12}"));
    const state = edit.getState();
    expect(state).toMatchObject({
      revision: done.revision,
      savedRevision: done.revision,
      canUndo: true,
      canRedo: false,
      busy: false,
      lease: null,
      pendingTask: null,
      overlay: [],
    });
    expect(state.revision).not.toBe(revision);
    await edit.undo();
    expect(read()).toBe(SCREEN);
    expect(edit.getState()).toMatchObject({ revision, canRedo: true });
    await edit.redo();
    expect(edit.getState().revision).toBe(done.revision);
  });

  it("translates IDs of edits that wait behind others", async () => {
    const edit = await open();
    const at = edit.getState().revision;
    // All three use the IDs from before the first.
    const moved = edit.move("n3", "n1", { at });
    const inserted = edit.insert("n0", "Divider", { at });
    const named = edit.set("n3", "content", "First", { at });
    expect(edit.getState().busy).toBe(true);
    await Promise.all([moved, inserted, named]);
    const children = read().match(/<(Text|Divider).*/g);
    expect(children).toEqual([
      "<Text>First</Text>",
      "<Text>하나 🎨</Text>",
      '<Text variant="muted">Two</Text>',
      "<Divider />",
    ]);
    expect(edit.resolve("n3", at)).toBe("n1");
    expect(edit.client.state!.history.entries).toHaveLength(3 + 1);
  });

  it("changes the structure and tells where nodes went", async () => {
    const edit = await open();
    const at = edit.getState().revision;
    const texts = () => read().match(/<(\/?Stack|Text|Row|Box|Divider)/g);
    const copied = await edit.duplicate("n1", { at });
    expect(edit.modelOf(copied.revision)?.layers).toHaveLength(5);
    // The IDs are still those from before the copy.
    const wrapped = await edit.wrap("n3", "Stack", { at });
    expect(texts()).toEqual([
      "<Stack",
      "<Text",
      "<Text",
      "<Text",
      "<Stack",
      "<Text",
      "</Stack",
      "</Stack",
    ]);
    const inner = edit.resolve("n3", at)!;
    const box = edit.modelOf(wrapped.revision)!.layers[
      Number(inner.slice(1)) - 1
    ];
    expect(box.name).toBe("Stack");
    await edit.reparent("n1", box.id, { index: 0 });
    await edit.unset("n0", "gap");
    expect(read()).toContain(`<Stack>
      <Text>하나 🎨</Text>
      <Text variant="muted">Two</Text>
      <Stack gap="sm">
        <Text>하나 🎨</Text>
        <Text>Three</Text>
      </Stack>
    </Stack>`);
    await edit.remove("n3");
    expect(edit.getState().model.layers).toHaveLength(3);
    for (let step = 0; step < 5; step++) await edit.undo();
    expect(read()).toBe(SCREEN);
  });

  it("accepts edits made on a position of a cancelled drag", async () => {
    const edit = await open();
    const { revision } = edit.getState();
    const gesture = edit.gesture();
    gesture.update({ type: "move", id: "n1", to: "n3" });
    await until(() => edit.getState().revision !== revision);
    const at = edit.getState().revision;
    void gesture.cancel();
    // The screen still shows the draft, where the node is n3.
    await edit.set("n3", "content", "First", { at });
    expect(read()).toBe(SCREEN.replace("하나 🎨", "First"));
  });

  it("draws the latest place of a drag over an earlier one", async () => {
    const edit = await open();
    const { revision } = edit.getState();
    edit.renderSucceeded(revision);
    const gesture = edit.gesture();
    gesture.update({ type: "move", id: "n1", to: "n3" });
    expect(edit.getState().overlay).toEqual([
      { type: "move", id: "n1", to: "n3" },
    ]);
    await until(() => edit.getState().revision !== revision);
    // The screen shows Two, Three, 하나 when the pointer is back at the second place.
    edit.renderSucceeded(edit.getState().revision);
    expect(edit.getState().overlay).toEqual([]);
    gesture.update({ type: "move", id: "n1", to: "n2" });
    expect(edit.getState().overlay).toEqual([
      { type: "move", id: "n3", to: "n2" },
    ]);
    await gesture.cancel();
  });

  it("commits a scrub once and shows it to others on the way", async () => {
    const edit = await open();
    const other = await open();
    const before = edit.client.state!.history.entries.length;
    const gesture = edit.gesture({ summary: "Scrub gap" });
    for (let gap = 9; gap <= 40; gap++)
      gesture.update({ type: "set", id: "n0", name: "gap", value: gap });
    gesture.update({ type: "set", id: "n0", name: "padding", value: 4 });
    expect(edit.getState().overlay).toHaveLength(2);
    await until(() => {
      const { model } = other.getState();
      return model.layers[0].fields.find((f) => f.name === "gap")?.value === 40;
    });
    expect(read()).toBe(SCREEN);
    expect(other.getState().pendingTask?.summary).toBe("Scrub gap");
    expect(other.getState().lease?.mine).toBe(false);
    await gesture.commit();
    expect(read()).toBe(SCREEN.replace("gap={8}", "gap={40} padding={4}"));
    const { entries } = edit.client.state!.history;
    expect(entries).toHaveLength(before + 1);
    const { entry } = await edit.client.call("history.read", {
      entry: entries.at(-1)!.id,
    });
    expect(entry.commands).toHaveLength(2);
    await until(() => !other.getState().pendingTask);
  });

  it("restores everything on cancel", async () => {
    const edit = await open();
    const other = await open();
    const { revision } = edit.getState();
    const gesture = edit.gesture();
    // Every position counts from the start of the drag.
    gesture.update({ type: "move", id: "n1", to: "n3" });
    await until(() => other.getState().revision !== revision);
    gesture.update({ type: "move", id: "n1", to: "n2" });
    await gesture.cancel();
    expect(edit.getState()).toMatchObject({
      revision,
      overlay: [],
      error: null,
      conflict: null,
      pendingTask: null,
      lease: null,
    });
    await until(() => other.getState().revision === revision);
    expect(read()).toBe(SCREEN);
    // A gesture that never moved does nothing.
    await edit.gesture().commit();
    await edit.gesture().cancel();
  });

  it.each<[string, EditCommand, EditCommand]>([
    [
      "a value",
      { type: "set", id: "n0", name: "gap", value: 30 },
      { type: "set", id: "n0", name: "gap", value: 8 },
    ],
    [
      "a place",
      { type: "move", id: "n1", to: "n3" },
      { type: "move", id: "n3", to: "n1" },
    ],
  ])(
    "draws %s from before a cancelled drag on a draft that comes late",
    async (_, command, back) => {
      const edit = await open();
      const { revision } = edit.getState();
      edit.renderSucceeded(revision);
      const gesture = edit.gesture();
      gesture.update(command);
      await until(() => edit.getState().revision !== revision);
      const draft = edit.getState().revision;
      const cancelled = gesture.cancel();
      expect(edit.overlayAt(draft)).toEqual([back]);
      await cancelled;
      expect(edit.getState().overlay).toEqual([]);
      edit.renderSucceeded(draft);
      expect(edit.getState().overlay).toEqual([back]);
      edit.renderSucceeded(revision);
      expect(edit.getState().overlay).toEqual([]);
      // The same on purpose is no draft of the cancelled drag.
      const again = edit.gesture();
      again.update(command);
      await again.commit();
      expect(edit.getState().revision).toBe(draft);
      edit.renderSucceeded(draft);
      expect(edit.getState().overlay).toEqual([]);
    },
  );

  it("does not apply an edit twice when the preview beats the answer", async () => {
    const slow = delaying("task.run");
    const edit = await open({ fetch: slow.fetch });
    const base = edit.getState().revision;
    edit.renderSucceeded(base);
    const saving = edit.move("n1", "n2");
    const command: EditCommand = { type: "move", id: "n1", to: "n2" };
    expect(edit.getState().overlay).toEqual([command]);
    await slow.done;
    // The answer is still on its way, but the event is here.
    await until(() => edit.getState().revision !== base);
    const next = edit.getState().revision;
    expect(edit.getState().overlay).toEqual([command]);
    edit.renderSucceeded(next);
    expect(edit.getState().overlay).toEqual([]);
    slow.release();
    await saving;
    expect(edit.getState()).toMatchObject({ revision: next, overlay: [] });
  });

  it("keeps the overlay until a slow preview shows the edit", async () => {
    const edit = await open();
    const base = edit.getState().revision;
    edit.renderSucceeded(base);
    const { revision } = await edit.set("n0", "gap", 30);
    expect(edit.getState().overlay).toHaveLength(1);
    // Back to what the screen still shows, so there is nothing to draw.
    await edit.set("n0", "gap", 8);
    expect(edit.getState()).toMatchObject({ revision: base, overlay: [] });
    // The screen passes through the version in between.
    edit.renderSucceeded(revision);
    edit.renderSucceeded(base);
    expect(edit.getState().overlay).toEqual([]);
  });

  it("drops a refused edit and explains it", async () => {
    const edit = await open();
    const error = await failure(edit.set("n0", "gap", -1));
    expect(error).toMatchObject({
      code: "edit_rejected",
      details: { reason: "invalid_value" },
    });
    expect(edit.getState()).toMatchObject({
      overlay: [],
      conflict: null,
      error: { code: "edit_rejected" },
      pendingTask: null,
    });
    edit.dismiss();
    expect(edit.getState().error).toBeNull();
    await edit.set("n0", "gap", 9);
    expect(read()).toContain("gap={9}");
  });

  it("gives way to an external save", async () => {
    const edit = await open();
    const at = edit.getState().revision;
    const gesture = edit.gesture();
    gesture.update({ type: "set", id: "n0", name: "gap", value: 20 });
    await until(() => edit.getState().revision !== at);
    const external = SCREEN.replace("Three", "Four");
    writeFileSync(join(root, file), external);
    // Nobody has to touch the gesture for this.
    await until(() => edit.getState().conflict);
    expect(edit.getState().overlay).toEqual([]);
    gesture.update({ type: "set", id: "n0", name: "gap", value: 21 });
    expect((await failure(gesture.commit())).code).toBe("revision_conflict");
    expect(read()).toBe(external);
    await until(
      () => edit.getState().model.layers[3].fields[0].value === "Four",
    );
    // An edit of what the save changed would overwrite it.
    const stale = await failure(edit.set("n3", "content", "Five", { at }));
    expect(stale.code).toBe("revision_conflict");
    expect(edit.getState().refused).toHaveLength(2);
    // Everything else is as it was. Setting the gap again settles that one only.
    await edit.set("n0", "gap", 9, { at });
    expect(read()).toBe(external.replace("gap={8}", "gap={9}"));
    expect(edit.getState().conflict).toMatchObject({ code: stale.code });
    expect(edit.getState().refused).toHaveLength(1);
    await edit.undo();
    expect(edit.getState().refused).toHaveLength(1);
    await edit.set("n3", "content", "Six");
    expect(edit.getState()).toMatchObject({ conflict: null, refused: [] });
  });

  it("forgets a refusal once the file has what was refused", async () => {
    const edit = await open();
    const { revision } = edit.getState();
    const set = { type: "set", id: "n0", name: "gap", value: 12 } as const;
    edit.refuse([set], revision, "Busy.");
    edit.refuse([{ type: "remove", id: "n2" }], revision, "Busy.");
    expect(edit.getState().refused).toHaveLength(2);
    const other = await open();
    const seen = async () => {
      const { revision } = other.getState();
      await until(() => edit.getState().revision === revision);
    };
    await other.set("n0", "padding", 4);
    await seen();
    expect(edit.getState().refused).toHaveLength(2);
    await other.set("n0", "gap", 12);
    await seen();
    expect(edit.getState().refused).toHaveLength(1);
    await other.remove("n2");
    await seen();
    expect(edit.getState()).toMatchObject({ refused: [], error: null });
  });

  it("moves an edit to what somebody else saved a moment before", async () => {
    const edit = await open();
    const at = edit.getState().revision;
    const above = SCREEN.replace(
      "<Text>하나",
      "<Text>New</Text>\n      <Text>하나",
    );
    // The client has not heard of it yet.
    writeFileSync(join(root, file), above);
    await edit.set("n2", "content", "Second");
    expect(read()).toBe(above.replace("Two", "Second"));
    // The version from the start is still good for what nobody touched.
    await edit.set("n3", "content", "Third", { at });
    expect(read()).toBe(
      above.replace("Two", "Second").replace("Three", "Third"),
    );
  });

  it("saves a value of a layer of which somebody else changed another one", async () => {
    const edit = await open();
    const other = await open();
    const { revision: at } = edit.getState();
    await other.set("n0", "padding", 4);
    await other.set("n2", "variant", "title");
    await other.set("n1", "content", "One");
    const { revision } = other.getState();
    await until(() => edit.getState().revision === revision);
    await edit.set("n0", "gap", 10, { at });
    await edit.set("n2", "content", "Zwei", { at });
    await edit.set("n1", "variant", "muted", { at });
    const after = SCREEN.replace("gap={8}", "gap={10} padding={4}")
      .replace("<Text>하나 🎨", '<Text variant="muted">One')
      .replace('"muted">Two', '"title">Zwei');
    expect(read()).toBe(after);
    for (const [id, name, value] of [
      ["n0", "padding", 8],
      ["n1", "content", "Uno"],
      ["n2", "variant", "muted"],
    ] as const)
      expect((await failure(edit.set(id, name, value, { at }))).code).toBe(
        "revision_conflict",
      );
    expect(read()).toBe(after);
  });

  describe("classes", () => {
    const HTML = `export default function Screen() {
  return (
    <main className="flex p-4">
      <h1 className="text-sm">Title</h1>
    </main>
  );
}
`;
    const change = (id: string, add: string[], remove: string[] = []) => ({
      ...{ type: "class" as const, id },
      ...{ add, remove },
    });
    const list = () => /<h1 className="([^"]*)"/.exec(read())?.[1];
    beforeEach(() => writeFileSync(join(root, file), HTML));

    it("keep what others added since the version of an edit", async () => {
      const edit = await open();
      const other = await open();
      const { revision: at } = edit.getState();
      await other.apply(change("h1", ["shadow-md", "italic"]));
      await until(() => edit.getState().revision !== at);
      await edit.apply(change("h1", ["opacity-50"]), { at });
      expect(list()).toBe("text-sm shadow-md italic opacity-50");
      // Both replace the same one, and nobody knows whose is meant.
      await other.apply(change("h1", ["text-lg"], ["text-sm"]));
      const { code } = await failure(
        edit.apply(change("h1", ["text-xl"], ["text-sm"]), { at }),
      );
      expect(code).toBe("revision_conflict");
      expect(list()).toBe("text-lg shadow-md italic opacity-50");
    });

    it("conflict with new ones that say the same", async () => {
      const edit = await open();
      edit.clash = (one, more) =>
        one.some((a) => more.some((b) => a.slice(0, 3) === b.slice(0, 3)));
      const other = await open();
      const { revision: at } = edit.getState();
      await other.apply(change("h1", ["mt-2"]));
      await until(() => edit.getState().revision !== at);
      const { code } = await failure(
        edit.apply(change("h1", ["mt-4"]), { at }),
      );
      expect(code).toBe("revision_conflict");
      await edit.apply(change("h1", ["mb-4"]), { at });
      expect(list()).toBe("text-sm mt-2 mb-4");
    });

    it("go on from a version that only the screen has shown", async () => {
      const other = await open();
      const shown = await other.apply(change("h1", ["shadow-md"]));
      const { model } = other.getState();
      await other.apply(change("h1", ["italic"]));
      await until(() => list() === "text-sm shadow-md italic");
      const late = await open();
      const { code } = await failure(
        late.apply(change("h1", ["opacity-50"]), { at: shown.revision }),
      );
      expect(code).toBe("revision_conflict");
      late.seen = (revision) =>
        revision === shown.revision ? model : undefined;
      await late.apply(change("h1", ["opacity-50"]), { at: shown.revision });
      expect(list()).toBe("text-sm shadow-md italic opacity-50");
    });

    it("tell a page with an older version what it does not have", async () => {
      const edit = await open();
      const { revision } = edit.getState();
      const first = change("h1", ["shadow-md"]);
      const second = change("h1", ["opacity-50"]);
      const one = edit.apply(first);
      const two = edit.apply(second);
      expect(edit.ahead(revision)).toEqual([first, second]);
      const { revision: middle } = await one;
      await two;
      // The screen shows both, and the page can still have the version before.
      edit.renderSucceeded(edit.getState().revision);
      expect(edit.getState().overlay).toEqual([]);
      expect(edit.ahead(revision)).toEqual([first, second]);
      expect(edit.ahead(middle)).toEqual([second]);
      expect(edit.ahead(edit.getState().revision)).toEqual([]);
      await edit.undo();
      expect(edit.ahead(edit.getState().revision)).toEqual([]);
      expect(list()).toBe("text-sm shadow-md");
    });

    it("take the place of those of an earlier position in a drag", async () => {
      const edit = await open();
      const { revision } = edit.getState();
      const gesture = edit.gesture();
      gesture.update(change("h0", ["p-5"], ["p-4"]));
      await until(() => edit.getState().revision !== revision);
      const middle = edit.getState().revision;
      gesture.update(change("h0", ["p-6"], ["p-4"]));
      // The draft on the screen has the first position already.
      expect(edit.ahead(middle)).toEqual([
        change("h0", ["p-6"], ["p-4", "p-5"]),
      ]);
      await gesture.commit();
      expect(read()).toBe(HTML.replace("p-4", "p-6"));
      await edit.undo();
      expect(read()).toBe(HTML);
    });

    it("make no version without a change", async () => {
      const edit = await open();
      const { revision } = edit.getState();
      const entries = edit.client.state!.history.entries.length;
      await edit.apply(change("h1", ["text-sm"], ["gone"]));
      expect(edit.getState().revision).toBe(revision);
      expect(edit.client.state!.history.entries).toHaveLength(entries);
      expect(read()).toBe(HTML);
    });
  });

  it("removes a layer once, however often it is asked to", async () => {
    const edit = await open();
    const at = edit.getState().revision;
    await Promise.all([
      edit.remove("n2", { at }),
      edit.remove("n2", { at }),
      edit.remove("n3", { at }),
    ]);
    expect(edit.getState()).toMatchObject({ error: null, conflict: null });
    expect(read()).not.toMatch(/Two|Three/);
  });

  it("keeps the last good model while the file has syntax errors", async () => {
    const edit = await open();
    const { revision, model } = edit.getState();
    writeFileSync(join(root, file), SCREEN.replace("</Stack>", ""));
    await until(() => edit.getState().broken);
    expect(edit.getState()).toMatchObject({ revision, model });
    expect(edit.getState().diagnostics[0]).toMatchObject({ stage: "syntax" });
    const error = await failure(edit.set("n0", "gap", 9));
    expect(error.message).toContain("Fix the syntax errors");
    writeFileSync(join(root, file), SCREEN);
    await until(() => !edit.getState().broken);
    expect(edit.getState().diagnostics).toEqual([]);
  });

  it("tells everyone about a screen that throws", async () => {
    const edit = await open();
    const other = await open();
    const { revision } = edit.getState();
    edit.renderFailed(revision, new Error("name is undefined"));
    await until(() => other.getState().diagnostics.length);
    const problem = { stage: "render", message: "name is undefined" };
    expect(other.getState().diagnostics).toEqual([
      { ...problem, elsewhere: true },
    ]);
    await until(() => edit.getState().diagnostics.length);
    expect(edit.getState().diagnostics).toEqual([problem]);
    edit.renderSucceeded(revision);
    await until(() => !other.getState().diagnostics.length);
  });

  it("refuses to edit what somebody else holds", async () => {
    const edit = await open();
    const other = await open();
    await edit.lock();
    await until(() => other.getState().lease);
    expect(other.getState().lease?.mine).toBe(false);
    expect((await failure(other.set("n0", "gap", 9))).code).toBe("lease_held");
    await edit.set("n0", "gap", 10);
    expect(edit.getState().lease?.mine).toBe(true);
    await edit.unlock();
    const { revision } = edit.getState();
    await until(() => !other.getState().lease);
    await until(() => other.getState().revision === revision);
    await other.set("n0", "gap", 11);
    expect(read()).toContain("gap={11}");
  });

  it("continues its session after a reload and drops the open drag", async () => {
    let value: string | null = null;
    const store: KeyStore = {
      load: () => value,
      save: (next) => void (value = next),
    };
    const edit = await open({ store });
    const { revision } = edit.getState();
    const { session } = edit.client;
    const gesture = edit.gesture();
    gesture.update({ type: "set", id: "n0", name: "gap", value: 20 });
    await until(() => edit.getState().revision !== revision);
    await edit.client.close();

    const again = await open({ store });
    expect(again.client.session).toBe(session);
    expect(again.getState()).toMatchObject({
      revision,
      pendingTask: null,
      lease: null,
    });
  });

  it("keeps the lease of a request whose screen opens before the agent has it", async () => {
    const { client } = await open();
    const path = `second-${file}`;
    writeFileSync(join(root, path), SCREEN);
    const { document } = await client.call("document.open", { path });
    const { leases } = await client.call("lease.acquire", {
      documents: [document.id],
    });
    await EditSession.open(client, path);
    const { task } = await client.call("task.begin", {
      summary: "Make the gap larger",
      targets: [{ document: document.id }],
      operations: ["set"],
      leases: leases.map(({ document, token }) => ({ document, token })),
    });
    expect(task.attached).toEqual([document.id]);
    // So does a screen that somebody comes back to.
    await EditSession.open(client, path);
    expect(client.state!.tasks.find((t) => t.id === task.id)?.state).toBe(
      "editing",
    );
  });

  it("does not send an edit again whose answer came before the connection was lost", async () => {
    const sockets: WebSocket[] = [];
    let deaf = false;
    class Deaf extends WebSocket {
      constructor(url: string, protocols: string[]) {
        super(url, protocols);
        sockets.push(this);
      }
      set onmessage(hear: (e: MessageEvent) => void) {
        super.onmessage = (e) => {
          if (!deaf) hear(e);
        };
      }
    }
    vi.stubGlobal("WebSocket", Deaf);
    const edit = await open().finally(() => vi.unstubAllGlobals());
    let left: unknown;
    edit.client.listen(() => {
      if (edit.client.status !== "ready") left ??= edit.unsent();
    });
    deaf = true;
    const saving = edit.set("n0", "gap", 20);
    await until(() => read().includes("gap={20}"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    deaf = false;
    sockets.at(-1)!.close();
    await saving;
    expect(left).toEqual([]);
    expect(edit.getState().source).toContain("gap={20}");
  });

  it("lets go of a file that was saved outside before it heard of that", async () => {
    const other = await open();
    // Hears of everything later than its requests are answered, as on a slow machine.
    class Slow extends WebSocket {
      set onmessage(hear: (e: MessageEvent) => void) {
        super.onmessage = (e) => void setTimeout(() => hear(e), 400);
      }
    }
    vi.stubGlobal("WebSocket", Slow);
    const edit = await open().finally(() => vi.unstubAllGlobals());
    const { revision } = other.getState();
    const gesture = edit.gesture();
    gesture.update({ type: "set", id: "n0", name: "gap", value: 20 });
    await until(() => other.getState().revision !== revision);
    writeFileSync(join(root, file), SCREEN.replace("Two", "Later"));
    await until(() => other.getState().source.includes("Later"));
    await failure(gesture.commit());
    // The lease lasts for a minute if nobody gives it back.
    await until(() => !other.getState().lease);
    await other.set("n0", "gap", 10);
    expect(read()).toContain("gap={10}");
  });

  it("follows the server through a crash", async () => {
    const edit = await open();
    await edit.set("n0", "gap", 10);
    const gesture = edit.gesture();
    gesture.update({ type: "set", id: "n0", name: "gap", value: 20 });
    await until(() => edit.getState().pendingTask);
    const { pid } = server;
    process.kill(pid!, "SIGKILL");
    expect((await failure(gesture.commit())).code).toBe("interrupted");
    const later = SCREEN.replace("Two", "Later");
    writeFileSync(join(root, file), later);
    await until(
      () =>
        edit.getState().connected &&
        edit.getState().model.layers[2]?.fields[0].value === "Later",
    );
    expect(server.pid).not.toBe(pid);
    expect(problems.join()).toContain("Starting it again");
    await edit.set("n0", "gap", 11);
    expect(read()).toBe(later.replace("gap={8}", "gap={11}"));
  });

  it("leaves what waits to the next page if this one is about to load again", async () => {
    let leaves = false;
    const edit = await open({ leaves: () => leaves });
    const { pid } = server;
    leaves = true;
    process.kill(pid!, "SIGKILL");
    await until(() => !edit.getState().connected);
    const saving = edit.set("n0", "gap", 10);
    await until(() => server.pid !== pid || server.status !== "running");
    await server.restart();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(edit.getState()).toMatchObject({ connected: false, unsent: 1 });
    expect(edit.unsent()).toHaveLength(1);
    expect(read()).toBe(SCREEN);
    // The page stayed after all.
    leaves = false;
    await saving;
    expect(read()).toBe(SCREEN.replace("gap={8}", "gap={10}"));
  }, 20_000);

  it("saves an edit that arrives before a new server has the document", async () => {
    let restarted = false;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let refused = () => {};
    const early = new Promise<void>((resolve) => (refused = resolve));
    const edit = await open({
      fetch: async (url, init) => {
        const { op } = JSON.parse(String(init?.body));
        if (restarted && op === "document.open") await gate;
        const response = await fetch(url, init);
        if (restarted && op === "task.run") refused();
        return response;
      },
    });
    const { pid } = server;
    restarted = true;
    process.kill(pid!, "SIGKILL");
    await until(() => !edit.getState().connected);
    const saved = edit.set("n0", "gap", 10);
    saved.catch(() => {});
    // After a second crash it stays away, and otherwise this does nothing.
    await until(() => server.pid !== pid || server.status !== "running");
    await server.restart();
    // It is sent again until the server answers, or it waits for the document.
    await Promise.race([early, new Promise((r) => setTimeout(r, 1500))]);
    expect(read()).toBe(SCREEN);
    release();
    await saved;
    expect(read()).toBe(SCREEN.replace("gap={8}", "gap={10}"));
    expect(edit.getState().error).toBeNull();
  }, 20_000);

  it("knows an edit whose answer got lost with the server, and saves the next ones", async () => {
    let lose = false;
    const edit = await open({
      fetch: async (url, init) => {
        const { op } = JSON.parse(String(init?.body));
        const response = await fetch(url, init);
        if (!lose || op !== "task.run") return response;
        // It is saved, and nobody gets to know.
        lose = false;
        process.kill(server.pid!, "SIGKILL");
        throw new TypeError("Failed to fetch");
      },
    });
    await edit.set("n0", "gap", 9);
    const { pid } = server;
    const at = edit.getState().revision;
    lose = true;
    const first = edit.set("n0", "gap", 10, { at });
    const second = edit.set("n0", "padding", 4, { at });
    expect(edit.getState().unsent).toBe(0);
    await until(() => edit.getState().unsent === 2);
    await until(() => server.pid !== pid || server.status !== "running");
    await server.restart();
    await Promise.all([first, second]);
    expect(read()).toBe(SCREEN.replace("gap={8}", "gap={10} padding={4}"));
    expect(edit.getState()).toMatchObject({ unsent: 0, error: null });
  }, 20_000);

  it("saves what waited into a file that somebody else changed, and tells what did not fit", async () => {
    let lose = false;
    const edit = await open({
      fetch: async (url, init) => {
        const { op } = JSON.parse(String(init?.body));
        const response = await fetch(url, init);
        if (!lose || op !== "task.run") return response;
        lose = false;
        process.kill(server.pid!, "SIGKILL");
        throw new TypeError("Failed to fetch");
      },
    });
    const { pid } = server;
    const at = edit.getState().revision;
    lose = true;
    const edits = [
      edit.set("n0", "gap", 10, { at }),
      edit.set("n1", "content", "One", { at }),
      edit.set("n2", "content", "Zwei", { at }),
      edit.set("n3", "variant", "muted", { at }),
    ];
    const done = Promise.allSettled(edits);
    await until(() => edit.getState().unsent === 4);
    // The first one is in the file, and the page never heard of that.
    const other = read().replace("Two", "Deux").replace("Three", "Trois");
    expect(other).toContain("gap={10}");
    writeFileSync(join(root, file), other);
    await until(() => server.pid !== pid || server.status !== "running");
    await server.restart();
    expect((await done).map((d) => d.status)).toEqual([
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
    ]);
    expect(read()).toBe(
      other
        .replace("하나 🎨", "One")
        .replace("<Text>Trois", '<Text variant="muted">Trois'),
    );
    const { missed, error, conflict } = edit.getState();
    expect(missed).toMatchObject({ saved: 3, edits: [{ said: [{}] }] });
    expect(missed?.edits[0].reason).toBeUndefined();
    expect([error, conflict]).toEqual([null, null]);
    // It stays until somebody has read it, also after another edit.
    await edit.set("n0", "gap", 11);
    expect(edit.getState().missed?.edits).toHaveLength(1);
    edit.forgetMissed();
    expect(edit.getState().missed).toBeNull();
  }, 20_000);

  it("tells whether only its own values lead from one version to another", async () => {
    const edit = await open();
    const { revision: start } = edit.getState();
    const { revision: one } = await edit.set("n0", "gap", 9);
    const { revision: two } = await edit.set("n1", "content", "One");
    expect(await edit.onlyOwnValues(start, two)).toBe(true);
    expect(await edit.onlyOwnValues(one, two)).toBe(true);
    expect(await edit.onlyOwnValues(two, one)).toBe(false);
    const { revision: moved } = await edit.move("n1", "n2");
    expect(await edit.onlyOwnValues(start, moved)).toBe(false);
    const other = await open();
    const { revision: theirs } = await other.set("n0", "gap", 30);
    await until(() => edit.getState().revision === theirs);
    expect(await edit.onlyOwnValues(moved, theirs)).toBe(false);
  });
});
