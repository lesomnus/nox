import { keepPicture } from "./before";
import { useSyncExternalStore } from "react";
import {
  agentStatus,
  Chat,
  defaultScope,
  delegateTask,
  deleteChat,
  listChats,
  openTask,
  pictureUrl,
  publishSelection,
  renameChat,
  startChat,
  StudioError,
  type AgentStatus,
  type Attachment,
  type ChatInfo,
  type ChatTurn,
  type Mention,
  type Permissions,
  type Selection,
  type Task,
} from "../client";
import { load, save } from "../state/persist";
import {
  current,
  getSession,
  getState,
  setPanel,
  setState as setStudio,
  settleEdits,
  subscribe as onStudio,
  nameOfLayer,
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
/** A picture that goes with the next message. */
export type PictureDraft = {
  /** A new one in base64, or the name of one the conversation has. */
  source: Attachment;
  /** Its address for this page. */
  url: string;
};
/** A message that waits until the agent is done with the one before. */
export type Queued = {
  id: number;
  prompt: string;
  mentions: Mention[];
  pictures: PictureDraft[];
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
  /** Selected layers that the person took out of the request, by their IDs. */
  dropped: readonly string[];
  draft: string;
  /** Layers and files named with `@`. */
  mentions: Mention[];
  pictures: PictureDraft[];
  queue: Queued[];
  /** The last message, which is being changed. */
  editing?: number;
  /** The list of conversations is shown in place of one. */
  browsing: boolean;
  scope: ScopeChoice;
  sending: boolean;
  /** Why the last request could not start. */
  problem?: string;
  /** The box for a request on the canvas, while it is open. */
  ask?: Ask;
  /** The layers that the last request was about, in the version it was sent for. */
  asked?: { ids: readonly string[]; revision: string };
  /** The change of a draft whose code is shown on the canvas. See `keyOf`. */
  inspected?: string;
};
/** Another place to write to the same conversation. Its text is its own. */
export type Ask = {
  text: string;
  /** The first turn that was sent from it, whose answer it shows. */
  since?: number;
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
  dropped: [],
  draft: "",
  mentions: [],
  pictures: [],
  queue: [],
  browsing: false,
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

export const setAsk = (patch: Partial<Ask>) =>
  state.ask && set({ ask: { ...state.ask, ...patch } });
export const closeAsk = () => set({ ask: undefined });
export const askId = "canvas-ask";
/** Opens the box next to the selection, with the cursor in it. */
export function openAsk() {
  // The panel tells how to set an assistant up.
  if (!state.status?.available || state.external) return showAssistant();
  if (getState().mode !== "design") return;
  set({ ask: state.ask ?? { text: "" }, inspected: undefined });
  // A menu that led here gives the focus back first.
  setTimeout(() => document.getElementById(askId)?.focus());
}
/** Sends what the box has. While the agent works it waits, like a message from the panel. */
export async function sendAsk(text: string) {
  const prompt = text.trim();
  if (!prompt || !state.ask) return;
  const last = state.chat?.getState().turns.at(-1)?.turn ?? 0;
  setAsk({ text: "", since: state.ask.since ?? last + 1 });
  await submit({ prompt, mentions: [], pictures: [] }, () => {
    if (state.ask && !state.ask.text) setAsk({ text: prompt });
  });
}
/** Whether the box shows what the banner of a task would say. */
export function useAskShows(id: string | undefined) {
  const chat = useAssistant((s) => (s.ask ? s.chat : undefined));
  if (!chat || !id) return false;
  return openTask(getSession().client, chat.getState())?.id === id;
}
export const inspect = (inspected: string | undefined) => set({ inspected });

const PROMPTS_MAX = 30;
let kept: string[] | undefined;
/** What this person asked for lately, in any conversation, the newest first. */
export const earlierPrompts = () =>
  // Storage gets a new one a moment later.
  (kept ??= load<{ list: string[] }>("prompts").list ?? []);
function remember(prompt: string) {
  kept = [prompt, ...earlierPrompts().filter((p) => p !== prompt)].slice(
    0,
    PROMPTS_MAX,
  );
  save("prompts", { list: kept });
}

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
  const { model } = getState();
  const node = meant().at(-1);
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
/** The selected layers that the request is about, with the one selected last at the end. */
export const meant = () =>
  getState().selection.filter((id) => !state.dropped.includes(id));
export function dropSelection(id: string) {
  set({ dropped: [...state.dropped, id] });
  void publish();
}

/** The version whose node ID a mention has. The canvas can move on before it is sent. */
const versions = new WeakMap<Mention, string>();
const upToDate = (mentions: Mention[]) =>
  mentions.flatMap((m): Mention[] => {
    const revision = versions.get(m);
    if (m.kind === "file" || !revision) return [m];
    const node = current(m.node, revision);
    return node ? [{ ...m, node }] : [];
  });
export function addMention(mention: Mention) {
  versions.set(mention, getState().model.revision);
  const key = JSON.stringify(mention);
  if (!state.mentions.some((m) => JSON.stringify(m) === key))
    set({ mentions: [...state.mentions, mention] });
}
export const setMentions = (mentions: Mention[]) => set({ mentions });
export const setPictures = (pictures: PictureDraft[]) => set({ pictures });
export const unqueue = (id: number) =>
  set({ queue: state.queue.filter((q) => q.id !== id) });
export const browse = (browsing: boolean) => set({ browsing });

export async function refreshChats() {
  const chats = await listChats().catch(() => undefined);
  if (chats) set({ chats });
}
function show(chat: Chat | undefined) {
  if (state.chat !== chat) state.chat?.close();
  save("assistant", { chat: chat?.id });
  if (state.chat !== chat) {
    unfollow();
    unfollow = () => {};
    if (chat)
      unfollow = chat.subscribe(() => {
        tellWork(chat);
        advance(chat);
      });
    tellWork(chat);
    set({ queue: [], editing: undefined });
  }
  set({ chat, external: "", problem: undefined, browsing: false });
}
let unfollow = () => {};
/** A draft that waits for review is locked again while the agent goes on with it. */
function tellWork(chat: Chat | undefined) {
  const now = chat?.getState();
  const agentTask = now?.running
    ? openTask(getSession().client, now)?.id
    : undefined;
  if (agentTask !== getState().agentTask) setStudio({ agentTask });
}
/** Sends what waits once the agent is done, unless the person stopped it. */
function advance(chat: Chat) {
  const { turns, running } = chat.getState();
  const [next, ...queue] = state.queue;
  if (running || state.sending || !next || state.chat !== chat) return;
  const outcome = turns.at(-1)?.outcome;
  if (outcome && ["review", "answered", "saved"].includes(outcome)) {
    set({ queue });
    return void send(next.prompt, next);
  }
  // Nothing is lost, but the person has to look first.
  const prompts = state.queue.map((q) => q.prompt);
  set({
    queue: [],
    draft: [...prompts, state.draft].filter(Boolean).join("\n\n"),
    mentions: [...state.queue.flatMap((q) => q.mentions), ...state.mentions],
    pictures: [...state.queue.flatMap((q) => q.pictures), ...state.pictures],
  });
}
export async function retitleChat(id: string, title: string) {
  try {
    await renameChat(id, title);
    set({ problem: undefined });
  } catch (e) {
    set({ problem: problemOf(e) });
  }
  await refreshChats();
}
export async function removeChat(id: string) {
  try {
    await deleteChat(id);
    if (state.chat?.id === id) {
      show(undefined);
      set({ browsing: true });
    }
    set({ problem: undefined });
  } catch (e) {
    set({ problem: problemOf(e) });
  }
  await refreshChats();
}

/** Puts the last message back into the field, to send it once more in another form. */
export function editTurn(turn: ChatTurn) {
  if (!state.chat) return;
  set({ editing: turn.turn, draft: turn.prompt, ...again(state.chat, turn) });
  focusComposer();
}
export const stopEditing = () =>
  set({ editing: undefined, draft: "", mentions: [], pictures: [] });
const again = (chat: Chat, { mentions, images }: ChatTurn) => ({
  mentions,
  pictures: images.map((name) => ({
    source: { name },
    url: pictureUrl(chat.id, name),
  })),
});
export function retryTurn(turn: ChatTurn) {
  if (state.chat)
    return send(turn.prompt, {
      ...again(state.chat, turn),
      replaces: turn.turn,
    });
}
/** Asks once more for everything a task was about, after the file changed under it. */
export function retryTask(task: Task) {
  const { chat } = state;
  const turns = chat?.getState().turns.filter((t) => t.task === task.id) ?? [];
  if (!chat || !turns.length) return send(task.summary, { again: true });
  const context = turns.map((turn) => again(chat, turn));
  // The node IDs of the old version mean something else now.
  const files = context
    .flatMap((c) => c.mentions)
    .filter((m) => m.kind === "file");
  return send(turns.map((t) => t.prompt).join("\n\n"), {
    mentions: files,
    pictures: context.flatMap((c) => c.pictures).slice(0, PICTURES_MAX),
    again: true,
  });
}
export const PICTURES_MAX = 4;
export const openChat = (id: string) => {
  if (state.chat?.id !== id) show(new Chat(getSession().client, id));
  else set({ external: "" });
};
export const newChat = () => show(undefined);

/** Loads what a chat needs and keeps the selection published. Call it once, after the store. */
export async function startAssistant() {
  let last = getState().selection.join();
  let timer = 0;
  onStudio(() => {
    const now = getState().selection.join();
    if (now !== last && state.dropped.length) set({ dropped: [] });
    last = now;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const { edit, model } = getState();
      // The server only takes the latest version. The canvas shows it in a moment.
      if (!edit.busy && edit.revision === model.revision) void publish();
    }, 80);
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
type Sending = {
  mentions?: Mention[];
  pictures?: PictureDraft[];
  replaces?: number;
  again?: boolean;
};
let queued = 0;
/** Sends what is in the field. While the agent works, it waits there for its turn. */
export function sendDraft() {
  const { draft, mentions, pictures, chat, external, editing } = state;
  const prompt = draft.trim();
  if (!prompt) return;
  // A changed message that has to wait is a new one.
  const waits = (!external && chat?.getState().running) || state.sending;
  set({ draft: "", mentions: [], pictures: [] });
  if (!waits) set({ editing: undefined });
  return submit(
    { prompt, mentions, pictures },
    () => {
      if (state.draft) return;
      set({ draft: prompt, mentions, pictures, editing });
    },
    editing,
  );
}
/** Sends a message now, or once the agent is done with the one before. */
function submit(
  { prompt, mentions, pictures }: Omit<Queued, "id">,
  failed: () => void,
  replaces?: number,
) {
  const { chat, external } = state;
  remember(prompt);
  if ((!external && chat?.getState().running) || state.sending)
    return set({
      queue: [...state.queue, { id: ++queued, prompt, mentions, pictures }],
    });
  return send(prompt, { mentions, pictures, replaces }, failed);
}

/** Every selected layer besides the one that “this” means. */
function others(): Mention[] {
  const { layers, file } = getState().model;
  return meant()
    .slice(0, -1)
    .flatMap((id) => {
      const layer = layers.find((l) => l.id === id);
      return layer
        ? {
            kind: "layer" as const,
            path: file,
            node: id,
            name: nameOfLayer(layer),
          }
        : [];
    });
}
/** Adds the files the person named to what may change. */
async function widen(scope: Permissions, mentions: Mention[]) {
  const { client } = getSession();
  const files = mentions.filter((m) => m.kind === "file" && m.write);
  const targets = [...scope.targets];
  for (const { path } of files) {
    const { document } = await client.call("document.open", { path });
    const at = targets.findIndex((t) => t.document === document.id);
    // The whole file, also where only a component of it was meant before.
    if (at < 0) targets.push({ document: document.id });
    else targets[at] = { document: document.id };
  }
  return { ...scope, targets };
}

/** Sends a request with the scope on the screen, to the chat or to an agent elsewhere. */
export async function send(
  text: string,
  { mentions: named = [], pictures = [], replaces, again }: Sending = {},
  failed = () => {},
) {
  const prompt = text.trim();
  if (!prompt || state.sending) return;
  const asked = { ids: meant(), revision: getState().model.revision };
  set({ sending: true, problem: undefined, browsing: false, asked });
  try {
    await publish();
    const { client } = getSession();
    const { external, chat } = state;
    const open = chat && !external && openTask(client, chat.getState());
    if (!open) await keepPicture();
    const wide = await widen(permissions(state), open ? [] : named);
    // An open request keeps its permissions. The agent can ask for more.
    const writable = open ? open.targets : wide.targets;
    const pathOf = (document: string) =>
      client.state?.documents[document]?.path;
    const mentions = [...others(), ...upToDate(named)].map((m) =>
      m.kind === "file"
        ? { ...m, write: writable.some((t) => pathOf(t.document) === m.path) }
        : m,
    );
    const extras = {
      mentions,
      images: pictures.map((p) => p.source),
      replaces,
      again,
    };
    // The agent has to find what was changed by hand a moment ago.
    if (open) await settleEdits();
    if (external) {
      const points = mentions.map((m) =>
        m.kind === "file" ? m.path : `${m.name} (${m.node})`,
      );
      const summary = [prompt, points.join(", ")].filter(Boolean).join(" — ");
      await delegateTask(client, { summary, actor: external, scope: wide });
    } else if (chat) await chat.send(prompt, wide, extras);
    else {
      const typing = document.activeElement?.id === composer;
      show(await startChat(client, { prompt, scope: wide, ...extras }));
      // The conversation has a field of its own.
      if (typing) focusComposer();
    }
  } catch (e) {
    failed();
    set({ problem: problemOf(e) });
  } finally {
    set({ sending: false });
    void refreshChats();
    if (state.chat) advance(state.chat);
  }
}

const composer = "assistant-input";
const focusComposer = () =>
  requestAnimationFrame(() => document.getElementById(composer)?.focus());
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
