import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { ClientMessage, StudioClient } from "../src/client/client";
import { StudioError, type Candidate } from "../src/client/protocol";
import { aboutUnopened } from "../src/client/unopened";
import type { WorkingFiles } from "./preview";
import { Screens } from "./screens";

let root: string;
/** What the edit server says about each file. */
let files: Record<string, Partial<Candidate> & { fails?: StudioError }>;
const gone = new StudioError("document_missing", "The file does not exist.");
const none = { problem: "It exports no component." };

beforeEach(() => {
  for (const path of Object.keys(documents)) delete documents[path];
  root = mkdtempSync(join(tmpdir(), "nox-screens-"));
  files = {};
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

let heard: (message: ClientMessage) => void = () => {};
const documents: Record<string, { path: string }> = {};
/** What a browser says after it has tried to draw a file. */
const drew = (path: string, message?: string) => {
  documents[path] = { path };
  heard({
    type: "event",
    event: "preview.reported",
    data: {
      document: path,
      stage: "render",
      diagnostics: message ? [{ message }] : [],
    },
  } as unknown as ClientMessage);
};
const client = {
  state: { documents },
  listen: (listener: typeof heard) => {
    heard = listener;
    return () => {};
  },
  call: async (op: string, { path }: { path?: string }) => {
    if (op === "workspace.list")
      return {
        files: Object.entries(files).map(([path, about]) => ({
          path,
          ...about,
        })),
        truncated: false,
      };
    const file = files[path!];
    if (!file) throw gone;
    if (file.fails) throw file.fails;
    return { document: { path } };
  },
} as unknown as StudioClient;
const working = {
  open: async (path: string) => path,
  version: () => undefined,
} as unknown as WorkingFiles;

const start = (path?: string) => {
  for (const name of Object.keys(files)) writeFileSync(join(root, name), "");
  return Screens.open(client, working, root, path, ["**/*.tsx"]);
};
async function ask(screens: Screens, body: object) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "127.0.0.1:1",
      origin: "http://127.0.0.1:1",
    },
    socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as IncomingMessage;
  let status = 0;
  let text = "";
  const res = {
    writeHead(code: number) {
      status = code;
      return res;
    },
    end: (body = "") => void (text = body),
  };
  await screens.handle(req, res as unknown as ServerResponse);
  return { status, ...(text && JSON.parse(text)) };
}

test("the first screen is the first file with a component", async () => {
  files = {
    "a.tsx": none,
    "b.tsx": {},
    "c.tsx": { screen: true },
  };
  const screens = await start();
  expect(screens.latest).toBe("c.tsx");
  expect(await ask(screens, { instead: [] })).toEqual({
    status: 200,
    current: "c.tsx",
  });
});

test("without a component there is no screen, and nothing fails", async () => {
  files = { "main.tsx": none };
  const screens = await start();
  expect(screens.latest).toBeUndefined();
  expect(await ask(screens, { instead: [] })).toEqual({ status: 200 });
});

test("a chosen screen that does not open is told once", async () => {
  files = { "main.tsx": none, "home.tsx": { screen: true } };
  const screens = await start("main.tsx");
  expect(screens.latest).toBe("home.tsx");
  const { current, problem } = await ask(screens, { instead: [] });
  expect(current).toBe("home.tsx");
  expect(problem).toMatchObject({ path: "main.tsx", code: "not_a_screen" });
  expect(await ask(screens, { instead: [] })).not.toHaveProperty("problem");
});

test("another file of the window comes before the others", async () => {
  files = {
    "a.tsx": { screen: true },
    "b.tsx": { screen: true },
    "c.tsx": { screen: true },
  };
  const screens = await start("a.tsx");
  delete files["a.tsx"];
  const answer = await ask(screens, {
    path: "a.tsx",
    instead: ["lost.tsx", "c.tsx"],
  });
  expect(answer).toMatchObject({
    current: "c.tsx",
    problem: { path: "a.tsx", code: "document_missing" },
  });
  const not = await ask(screens, {
    path: "c.tsx",
    instead: [],
    not: ["c.tsx"],
  });
  expect(not.current).toBe("b.tsx");
});

test("what cannot be drawn comes last, and the chosen screen first", async () => {
  const names = ["account", "home", "invoice", "orders", "team"];
  const all = () =>
    (files = Object.fromEntries(
      names.map((name) => [`${name}.tsx`, { screen: true }]),
    ));
  all();
  const screens = await start("home.tsx");
  const lose = async (path: string) => {
    delete files[path];
    const { current } = await ask(screens, {
      path,
      instead: ["invoice.tsx", "account.tsx"],
    });
    return current;
  };
  drew("orders.tsx");
  drew("team.tsx", "It throws.");
  drew("team.tsx");
  drew("invoice.tsx", "It has no order.");
  expect(await lose("account.tsx")).toBe("home.tsx");
  expect(await lose("home.tsx")).toBe("team.tsx");
  expect(await lose("team.tsx")).toBe("orders.tsx");
  // Nothing is known about this one.
  all();
  delete files["home.tsx"];
  delete files["team.tsx"];
  expect(await lose("orders.tsx")).toBe("account.tsx");
  expect(await lose("account.tsx")).toBe("invoice.tsx");
});

test("a file that somebody asks for opens or says why not", async () => {
  files = { "a.tsx": { screen: true } };
  const screens = await start();
  expect(await ask(screens, { path: "b.tsx" })).toEqual({
    status: 400,
    code: "document_missing",
    message: "The file does not exist.",
  });
});

test("only an edit server that is away is no matter of the file", async () => {
  files = { "a.tsx": { screen: true } };
  const screens = await start();
  const fails = new StudioError("unavailable", "It does not answer.");
  files = { "a.tsx": { fails }, "b.tsx": { screen: true } };
  expect(await ask(screens, { path: "a.tsx", instead: [] })).toMatchObject({
    status: 503,
    code: "unavailable",
  });
});

test("every reason has its own words", () => {
  const path = "src/billing.tsx";
  const say = (code: string, message: string, renamed?: string) => {
    const { title, text } = aboutUnopened({ path, code, message, renamed });
    return `${title}: ${text}`;
  };
  expect(say("document_missing", gone.message)).toBe(
    "billing.tsx is no longer there: It was deleted, moved, or belongs to another branch.",
  );
  expect(say("document_missing", gone.message, "src/invoices.tsx")).toBe(
    "billing.tsx has another name: It is called invoices.tsx now, and is open here.",
  );
  expect(say("document_missing", gone.message, "app/billing.tsx")).toBe(
    "billing.tsx was moved: It is app/billing.tsx now.",
  );
  expect(say("not_a_screen", none.problem)).toBe(
    "billing.tsx was not opened: It exports no component.",
  );
});
