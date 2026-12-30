import { useSyncExternalStore } from "react";
import {
  frameSources,
  openNetwork,
  reaches,
  type FrameNetwork,
  type NetworkAnswer,
  type NetworkRequest,
} from "../client/network";
import { screenOrigin } from "../frame/protocol";
import { appInfo } from "./app";
import { noticesOpen, showNotices } from "./notices";
import { getSession, notify } from "./store";

// Where the screens may go, as far as a person decides it here. The frames only name hosts.

const KEPT = "nox-studio-kept-hosts";
const RAN = "nox-studio-assistant-ran";
const TOLD = "nox-studio-told-network";

/** A change that the person asked for and that is not done yet. */
export type NetworkChange = {
  request: NetworkRequest;
  /** Hosts that the person left out of it, which stay blocked once it is done. */
  rest?: readonly string[];
  /** Asks once more, because of the assistant. */
  confirm?: boolean;
  busy?: boolean;
  /** What is left to do by hand. */
  answer?: Exclude<NetworkAnswer, { state: "changed" }>;
  error?: string;
};
type State = {
  /** Hosts that stay blocked without another question, until the tab is closed. */
  kept: readonly string[];
  /** The person has answered a notice that said what is new about the network. */
  told: boolean;
  change?: NetworkChange;
};

function restored(): readonly string[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "[]");
    return Array.isArray(kept) ? kept.map(String) : [];
  } catch {
    return [];
  }
}
let state: State = { kept: restored(), told: !!localStorage.getItem(TOLD) };
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const notify of listeners) notify();
}
function setKept(kept: readonly string[]) {
  sessionStorage.setItem(KEPT, JSON.stringify(kept));
  set({ kept });
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
export const useNetworkState = () =>
  useSyncExternalStore(subscribe, () => state);

export function keepBlocked(hosts: readonly string[]) {
  setKept([...new Set([...state.kept, ...hosts])]);
}
/** Whoever has answered the first notice knows what it is about. */
export function answeredNotice() {
  localStorage.setItem(TOLD, "1");
  set({ told: true });
}
/** Has the notice ask about a host again. */
export function askAgain(host: string) {
  setKept(state.kept.filter((h) => h !== host));
  showNotices();
}

/**
 * What the assistant has to do with a request of the screen. Its code can be what makes the request,
 * and a person who just let that code run may take the question for a part of it.
 */
export function assistantRan(): "ran" | "waits" | undefined {
  const tasks = getSession().client.state?.tasks ?? [];
  const open = tasks.filter(
    ({ by, state }) =>
      by.kind === "ai" && !["rolled_back", "cancelled"].includes(state),
  );
  // Saving counts as the permission. A draft without code has nothing to run.
  const ran = open.some(
    ({ execution, state }) =>
      execution === "approved" ||
      (state === "committed" && execution !== "not_needed"),
  );
  if (ran) sessionStorage.setItem(RAN, "1");
  if (ran || sessionStorage.getItem(RAN)) return "ran";
  return open.some(({ execution }) => execution === "pending")
    ? "waits"
    : undefined;
}
/** Remembers it also when nobody asks and the task is over. */
export const watchAssistant = () =>
  getSession().client.listen(() => void assistantRan());
export const useAssistantRan = () =>
  useSyncExternalStore(
    (notify) => getSession().client.listen(notify),
    assistantRan,
  );

/** Whether a change lets the screens reach more than now. */
function opens(request: NetworkRequest) {
  if ("allow" in request) return true;
  const { network = openNetwork, listedHosts = [] } = appInfo();
  if (network.mode === "open" || request.mode === "same-origin") return false;
  return (
    request.mode === "open" || listedHosts.some((h) => !reaches(network, h))
  );
}

/** Whether the bar with the notices is only open for the change. */
let lent = false;
/** Starts a change. Nothing happens yet if the person has to say so once more. */
export function askNetwork(
  request: NetworkRequest,
  rest: readonly string[] = [],
) {
  if (state.change?.busy) return;
  // The rest of it happens there, wherever it was asked.
  if (!noticesOpen()) lent = true;
  showNotices();
  if (opens(request) && assistantRan())
    return set({ change: { request, rest, confirm: true } });
  set({ change: { request, rest } });
  void send(request);
}
export const confirmNetwork = () => {
  const { change } = state;
  if (change && !change.busy) void send(change.request);
};
export const createConfig = () => {
  const { change } = state;
  if (change && !change.busy) void send({ ...change.request, create: true });
};
export function forgetNetwork() {
  set({ change: undefined });
  // Whoever had it open answers the other notices next.
  if (lent) showNotices(false);
  lent = false;
}

async function send(request: NetworkRequest) {
  set({ change: { ...state.change, request, confirm: false, busy: true } });
  const change = await post(request);
  const { rest } = state.change ?? {};
  if (change) return set({ change: { ...change, rest } });
  finish();
}
function finish() {
  keepBlocked(state.change?.rest ?? []);
  forgetNetwork();
}
async function post(
  request: NetworkRequest,
): Promise<NetworkChange | undefined> {
  try {
    const response = await fetch("/__nox/network", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-nox-session": getSession().client.credentials,
      },
      body: JSON.stringify(request),
    });
    const answer = (await response.json()) as
      | NetworkAnswer
      | { state?: undefined; error?: string };
    if (!answer.state)
      return { request, error: answer.error ?? "Studio did not answer." };
    if (answer.state !== "changed") return { request, answer };
    notify(
      "allow" in request
        ? `Allowed ${request.allow.join(", ")} in ${answer.file}.`
        : `Changed the network of the screen in ${answer.file}.`,
    );
  } catch {
    return { request, error: "Studio is not connected. Try again." };
  }
}

/** What is asked for holds, whoever wrote it. */
function isDone({ request }: NetworkChange, network: FrameNetwork) {
  return "allow" in request
    ? request.allow.every((host) => reaches(network, host))
    : request.mode === network.mode;
}

/**
 * The dev server has another policy now. The frames get it when they load anew. A frame that leaves
 * is held by the policy of this page, which can only become stricter while it is open.
 */
export function adoptNetwork(network: FrameNetwork) {
  if (network.mode !== "open") {
    const meta = document.createElement("meta");
    meta.httpEquiv = "Content-Security-Policy";
    meta.content = frameSources(network, screenOrigin(location));
    document.head.append(meta);
  }
  setKept(state.kept.filter((host) => !reaches(network, host)));
  const { change } = state;
  if (change && !change.confirm && isDone(change, network)) finish();
}
