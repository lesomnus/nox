// One server for every page of the origin. The page that has the lock runs it, and the others reach
// it over a channel. When that page goes, the next one starts it again with the same data.
import type { Answer, Ask, Call } from "./protocol";

const NAME = "stock-sandbox";
type Message = { ask: Ask } | { said: Answer } | { ready: true };

let channel: BroadcastChannel | undefined;
let worker: Worker | undefined;
const open = new Map<string, { ask: Ask; done(answer: Answer): void }>();

const send = (ask: Ask) =>
  worker ? worker.postMessage(ask) : channel!.postMessage({ ask });
/** What nobody answered goes to the server that is there now. */
const sendAgain = () => open.forEach(({ ask }) => send(ask));
function settle(answer: Answer) {
  open.get(answer.id)?.done(answer);
  open.delete(answer.id);
}

function lead() {
  return new Promise<never>((_, failed) => {
    if (!crossOriginIsolated)
      return failed(new Error("The sandbox needs an isolated page."));
    const next = new Worker(new URL("./sandbox-worker.ts", import.meta.url), {
      type: "module",
    });
    next.onerror = (e) => failed(new Error(e.message || "No worker."));
    next.onmessage = ({ data }: MessageEvent<Answer | { ready: true }>) => {
      if ("ready" in data) {
        worker = next;
        sendAgain();
        return channel!.postMessage(data);
      }
      settle(data);
      channel!.postMessage({ said: data });
    };
  });
}
function start() {
  channel = new BroadcastChannel(NAME);
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if ("ask" in data) worker?.postMessage(data.ask);
    else if ("said" in data) settle(data.said);
    else sendAgain();
  };
  navigator.locks.request(NAME, lead).catch((e: Error) => {
    console.error(e);
    for (const id of open.keys()) settle({ id, error: e.message });
  });
}

/** Calls the server in the page, as somebody. */
export const sandbox = (as: string): Call =>
  function <T>(method: string, input = {}) {
    if (!channel) start();
    return new Promise<T>((resolve, reject) => {
      const ask = { id: crypto.randomUUID(), method, input, as };
      const done = ({ value, error }: Answer) =>
        error ? reject(new Error(error)) : resolve(value as T);
      open.set(ask.id, { ask, done });
      send(ask);
    });
  };
