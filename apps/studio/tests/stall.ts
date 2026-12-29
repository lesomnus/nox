import type { Frame, Page, Request, TestInfo } from "@playwright/test";
import { writeFileSync } from "node:fs";

/** What the page and its frames go through, in this order. See `step` in `src/boot.js`. */
const PAGE = [
  ["html", "the HTML of the page"],
  ["client", "the client of Vite"],
  ["modules", "the entry modules"],
  ["app", "what the dev server knows about the app"],
  ["screen", "the choice of the first screen"],
  ["socket", "the socket of the edit server"],
  ["document", "the first document"],
  ["version", "the version for the canvas"],
  ["rendered", "the first render"],
  ["frame", "the first report of a frame"],
] as const;
const FRAME = [
  ["html", "the HTML of the frame"],
  ["client", "the client of Vite"],
  ["modules", "the entry modules"],
  ["state", "what Studio wants to see"],
  ["report", "the first report"],
] as const;

type Boot = {
  steps: { step: string; at: number }[];
  heard?: unknown;
};
type Asked<T> = T | { problem: string };
/** A page that hangs does not answer. */
const soon = <T>(work: Promise<T>): Promise<Asked<T>> =>
  Promise.race([
    work.catch((e: Error) => ({ problem: e.message.split("\n")[0] })),
    new Promise<{ problem: string }>((resolve) =>
      setTimeout(() => resolve({ problem: "It does not answer." }), 3000),
    ),
  ]);
const bootOf = (frame: Frame) =>
  soon(
    frame.evaluate(() => {
      const boot = (globalThis as { __noxBoot?: Boot }).__noxBoot;
      return {
        steps: boot?.steps ?? [],
        heard: boot?.heard,
        now: Math.round(performance.now()),
        ready: document.readyState,
        shown: document.body?.innerText.slice(0, 300) ?? "",
      };
    }),
  );
const lineOf = (
  order: readonly (readonly [string, string])[],
  steps: Boot["steps"],
) => {
  const done = new Map(steps.map(({ step, at }) => [step, at]));
  const pending = order.filter(([step]) => !done.has(step));
  return [
    pending.length
      ? `waits for: ${pending[0][1]}`
      : "went through all steps of its start",
    ...order.map(
      ([step, name]) =>
        `  ${done.has(step) ? `${done.get(step)} ms` : "pending"}  ${name}`,
    ),
  ];
};

/** Follows what a page asks for, so that `explain` can tell what never came. */
export function watch(page: Page) {
  const started = Date.now();
  const time = () => `${Date.now() - started} ms`;
  const open = new Map<Request, string>();
  const failed: string[] = [];
  const sockets: {
    url: string;
    since: string;
    last: string;
    ended?: string;
  }[] = [];
  page.on("request", (r) => void open.set(r, time()));
  page.on("requestfinished", (r) => void open.delete(r));
  page.on("requestfailed", (r) => {
    open.delete(r);
    failed.push(`${time()} ${r.failure()?.errorText} ${r.url()}`);
  });
  page.on("websocket", (socket) => {
    const known: (typeof sockets)[number] = {
      url: socket.url().replace(/\?.*/, ""),
      since: time(),
      last: "nothing",
    };
    sockets.push(known);
    socket.on("framereceived", () => (known.last = time()));
    socket.on("close", () => (known.ended = time()));
  });

  /** Says where Studio is, as a text. */
  return async function explain(logs: Record<string, readonly string[]>) {
    const frames = page.frames().filter((f) => f !== page.mainFrame());
    const [own, ...others] = await Promise.all(
      [page.mainFrame(), ...frames].map(bootOf),
    );
    const about = (
      name: string,
      boot: typeof own,
      order: Parameters<typeof lineOf>[0],
    ) =>
      "problem" in boot
        ? [`${name}: ${boot.problem}`]
        : [
            `${name}, after ${boot.now} ms, ${boot.ready}, ${lineOf(order, boot.steps).join("\n")}`,
            `  shows: ${JSON.stringify(boot.shown)}`,
          ];
    return [
      `${time()} after the start of the test`,
      ...about("The page", own, PAGE),
      `  the last that it heard of a frame: ${"problem" in own ? "unknown" : JSON.stringify(own.heard ?? null)}`,
      ...others.flatMap((boot, i) =>
        about(`Frame ${i + 1} (${frames[i].url()})`, boot, FRAME),
      ),
      "",
      `Requests without an answer: ${open.size}`,
      ...[...open].map(([r, at]) => `  since ${at} ${r.method()} ${r.url()}`),
      `Requests that failed: ${failed.length}`,
      ...failed.slice(-20).map((line) => `  ${line}`),
      "Sockets:",
      ...sockets.map(
        (s) =>
          `  since ${s.since} ${s.url}, last message: ${s.last}${s.ended ? `, closed: ${s.ended}` : ""}`,
      ),
      ...Object.entries(logs).flatMap(([name, lines]) => [
        "",
        `${name}, the last ${lines.length} lines:`,
        ...lines.map((line) => `  ${line}`),
      ]),
    ].join("\n");
  };
}

/** Adds the explanation to the result of a test. CI keeps the files of a failed one. */
export async function attachStall(info: TestInfo, text: string) {
  const path = info.outputPath("studio-state.txt");
  writeFileSync(path, text);
  await info.attach("studio-state", { path, contentType: "text/plain" });
}
