import { useSyncExternalStore } from "react";
import {
  agentStatus,
  Chat,
  defaultScope,
  delegateTask,
  listChats,
  publishSelection,
  startChat,
  StudioError,
  type AgentStatus,
  type ChatInfo,
  type Permissions,
  type Selection,
} from "../client";
import { load, save } from "../state/persist";
import {
  getSession,
  getState,
  setPanel,
  subscribe as onStudio,
} from "../state/store";

/** What the person lets the agent change with the next request. */
export type ScopeChoice = {
  /** The whole file instead of the component around the selection. */
  whole: boolean;
  /** Design commands: properties, text, order, Nox components. */
  layout: boolean;
  /** JSX written as code. */
  markup: boolean;
  /** State, handlers and other code. */
  behavior: boolean;
  /** Modules whose imports may change. */
  imports: string[];
};
export type AssistantState = {
  /** Undefined until the service answered. */
  status?: AgentStatus;
  chats: ChatInfo[];
  /** The conversation on the screen, or none for a new one. */
  chat?: Chat;
  /** An AI session that somebody runs elsewhere, instead of the chat. */
  external: string;
  /** What was published for “this”. */
  selection: Selection | null;
  /** The person took the selection out of the request. */
  dropped: boolean;
  draft: string;
  scope: ScopeChoice;
  sending: boolean;
  /** Why the last request could not start. */
  problem?: string;
};

const initial: ScopeChoice = {
  whole: false,
  layout: true,
  markup: true,
  behavior: true,
  imports: ["react", "@lesomnus/nox"],
};
let state: AssistantState = {
  chats: [],
  external: "",
  selection: null,
  dropped: false,
  draft: "",
  scope: initial,
  sending: false,
};
const listeners = new Set<() => void>();
export const getAssistant = () => state;
function set(patch: Partial<AssistantState>) {
  state = { ...state, ...patch };
  for (const notify of listeners) notify();
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
/** Selectors must return a stable value for an unchanged state. */
export const useAssistant = <T>(select: (state: AssistantState) => T): T =>
  useSyncExternalStore(subscribe, () => select(state));

export const setDraft = (draft: string) => set({ draft });
export const setScope = (patch: Partial<ScopeChoice>) =>
  set({ scope: { ...state.scope, ...patch } });
export const setExternal = (external: string) =>
  set({ external, problem: undefined });

/** The permissions of the next request. */
export function permissions({
  scope,
  selection,
}: Pick<AssistantState, "scope" | "selection">): Permissions {
  const { document } = getSession();
  const component = scope.whole ? null : (selection?.component ?? null);
  return {
    ...defaultScope({ document, component }),
    ...(!scope.layout && { operations: [] }),
    code: [
      ...(scope.markup ? ["jsx" as const] : []),
      ...(scope.behavior ? ["logic" as const] : []),
    ],
    imports: scope.imports,
  };
}
export const allowsNothing = ({ layout, markup, behavior }: ScopeChoice) =>
  !layout && !markup && !behavior;

let publishing: Promise<unknown> = Promise.resolve();
let published = "";
/** Tells AI sessions what the person selected. */
function publish() {
  const { client, document } = getSession();
  const { selected, model } = getState();
  const node = state.dropped ? undefined : selected || undefined;
  const key = JSON.stringify([document, model.revision, node]);
  if (key === published) return publishing;
  published = key;
  publishing = publishing.then(async () => {
    if (key !== published) return;
    try {
      const { revision } = model;
      const selection = await publishSelection(client, {
        document,
        revision,
        node,
      });
      if (key === published) set({ selection });
    } catch {
      // The canvas was a version behind. The next one publishes again.
      if (key === published) published = "";
    }
  });
  return publishing;
}
export function dropSelection() {
  set({ dropped: true });
  void publish();
}

export async function refreshChats() {
  const chats = await listChats().catch(() => undefined);
  if (chats) set({ chats });
}
function open(chat: Chat | undefined) {
  if (state.chat !== chat) state.chat?.close();
  save("assistant", { chat: chat?.id });
  set({ chat, external: "", problem: undefined });
}
export const openChat = (id: string) => {
  if (state.chat?.id !== id) open(new Chat(getSession().client, id));
  else set({ external: "" });
};
export const newChat = () => open(undefined);

/** Loads what a chat needs and keeps the selection published. Call it once, after the store. */
export async function startAssistant() {
  let last = getState().selected;
  let timer = 0;
  onStudio(() => {
    const { selected } = getState();
    if (selected !== last && state.dropped) set({ dropped: false });
    last = selected;
    clearTimeout(timer);
    timer = window.setTimeout(publish, 80);
  });
  void publish();
  const [status, chats] = await Promise.all([
    agentStatus().catch(
      (e: Error): AgentStatus => ({
        provider: "off",
        model: null,
        available: false,
        reason: e.message,
        external: { config: "", command: "" },
      }),
    ),
    listChats().catch(() => []),
  ]);
  set({ status, chats });
  const saved = load<{ chat: string }>("assistant").chat;
  const known = chats.find((c) => c.id === saved);
  if (known && !state.chat) openChat(known.id);
}

const problemOf = (e: unknown) => {
  if (e instanceof StudioError && e.code === "lease_held")
    return "Somebody else is editing this file. Try again when they are done.";
  return e instanceof Error ? e.message : String(e);
};
/** Sends a request with the scope on the screen, to the chat or to an agent elsewhere. */
export async function send(prompt: string) {
  const text = prompt.trim();
  if (!text || state.sending) return;
  const fromDraft = prompt === state.draft;
  set({ sending: true, problem: undefined, ...(fromDraft && { draft: "" }) });
  try {
    await publish();
    const { client } = getSession();
    const scope = permissions(state);
    const { external, chat } = state;
    if (external)
      await delegateTask(client, { summary: text, actor: external, scope });
    else if (chat) await chat.send(text, scope);
    else {
      const started = await startChat(client, { prompt: text, scope });
      open(started);
    }
  } catch (e) {
    const draft = state.draft || !fromDraft ? {} : { draft: text };
    set({ problem: problemOf(e), ...draft });
  } finally {
    set({ sending: false });
    void refreshChats();
  }
}

const composer = "assistant-input";
export const composerId = composer;
/** Opens the panel with the cursor in the request, or closes it from there. */
export function toggleAssistant() {
  const { aside } = getState().panels;
  const input = document.getElementById(composer);
  if (aside.open && (!input || input === document.activeElement))
    return setPanel("aside", { open: false });
  showAssistant();
}
export function showAssistant() {
  setPanel("aside", { open: true });
  requestAnimationFrame(() => document.getElementById(composer)?.focus());
}
