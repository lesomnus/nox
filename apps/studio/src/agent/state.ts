import { keepPicture } from "./before";
import { useSyncExternalStore } from "react";
import { tidyContext } from "../../agent/tidy";
import { tidyFor } from "./tidy";
import {
  askForMore,
  type StudioClient,
  adoptTask,
  agentStatus,
  Chat,
  defaultScope,
  delegateTask,
  deleteChat,
  discardTask,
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
import type { Model } from "../../../../tooling/catalog";
import { matchLayers } from "../client/match";
import { isActive } from "../client/state";
import { viewOf } from "../state/component";
import { readModel } from "../state/html";
import type { Marked } from "../state/marks";
import { load, save } from "../state/persist";
import { openScreen } from "../state/screens";
import {
  current,
  getSession,
  getState,
  holderOf,
  useStudio,
  setPanel,
  setState as setStudio,
  settleEdits,
  subscribe as onStudio,
  nameOf,
  nameOfLayer,
  notify as tell,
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
/** The screen a request was written on, and what it is about there. */
type Place = {
  path: string;
  document: string;
  revision: string;
  layers: Model["layers"];
  /** The selected layers in that version. */
  ids: readonly string[];
  /** Those besides the last one, by their names. */
  others: Mention[];
  scope: ScopeChoice;
  /** The component that was open by itself. */
  component: string | null;
};
/** A message that waits until the agent is done with the one before. */
export type Queued = {
  id: number;
  prompt: string;
  mentions: Mention[];
  pictures: PictureDraft[];
  on: Place;
  /** The conversation that has to be done first, or none while that is only being started. */
  after?: Chat;
  /** It is about another screen than that conversation, so it begins one of its own. */
  fresh: boolean;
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
  /** The conversation about the screen that was just opened is on its way. */
  arriving: boolean;
  /** Why the last request could not start. */
  problem?: string;
  /** The box for a request on the canvas, while it is open. */
  ask?: Ask;
  /** The layers that the last request was about, in the version it was sent for. */
  asked?: { path: string; ids: readonly string[]; revision: string };
  /** The change of a draft whose code is shown on the canvas. */
  inspected?: Inspected;
  /** The change to open once the canvas has it. See `markKey`. */
  target?: string;
};
export type Inspected = {
  /** Another one each time that somebody opens a change. */
  serial: number;
  /** As the draft has it now. The next version of the draft has another object for it. */
  change: Marked;
  file: string;
  task: string;
  /** The person takes it back, so nobody has to say that it is gone. */
  leaving?: boolean;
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
  arriving: false,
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
  const focus = () => document.getElementById(askId)?.focus();
  // The next key belongs to the box, also if the page is slow. React has drawn it by then.
  queueMicrotask(focus);
  // A menu that led here gives the focus back first.
  setTimeout(focus);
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
/** Asks to tidy up, on the canvas or, for an agent elsewhere, in the panel. */
export function askToTidy(prompt: string) {
  openAsk();
  if (!state.external) return sendAsk(prompt);
  return submit({ prompt, mentions: [], pictures: [] }, () => {});
}
/** Begins a request that the person can still change, on the canvas or in the panel. */
export function askAbout(text: string) {
  openAsk();
  if (state.ask) setAsk({ text });
  else set({ draft: text });
}
/** Whether the box shows what the banner of a task would say. */
export function useAskShows(id: string | undefined) {
  const chat = useAssistant((s) => (s.ask ? s.chat : undefined));
  if (!chat || !id) return false;
  return openTask(getSession().client, chat.getState())?.id === id;
}
let opened = 0;
/** Shows the code of a change, or of none. Its draft need not be one of the open file. */
export function inspect(
  change: Marked | undefined,
  task = holderOf(getState())?.task?.id,
) {
  const now = getState();
  set({
    target: undefined,
    inspected:
      change && task
        ? { serial: ++opened, change, file: now.model.file, task }
        : undefined,
  });
}
/** Shows a change that is on the canvas in a moment. */
export const inspectSoon = (target: string) =>
  set({ target, inspected: undefined });
/**
 * Changes what is open, or closes it, unless the person has opened something else since. What was
 * waited for can take longer than the next click.
 */
export function updateInspected(
  serial: number,
  patch: Partial<Pick<Inspected, "change" | "leaving">> | undefined,
) {
  const { inspected } = state;
  if (inspected?.serial === serial)
    set({ inspected: patch && { ...inspected, ...patch } });
}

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

/** The component that a request is about: the one around the selection, or else the one that is open. */
export const useComponent = () => {
  const open = useStudio((s) => s.component);
  return useAssistant((s) => s.selection?.component) ?? open;
};
/** The permissions of the next request. */
export function permissions(
  {
    scope,
    selection,
    component: open = getState().component,
  }: Pick<AssistantState, "scope" | "selection"> & {
    component?: string | null;
  },
  document = getSession().document,
): Permissions {
  const component = scope.whole ? null : (selection?.component ?? open ?? null);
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
let lent = false;
/** Tells AI sessions what the person selected. */
function publish() {
  // The request of another screen is about what was selected there.
  if (lent) return publishing;
  const { client, document } = getSession();
  const { model } = getState();
  const nodes = meant();
  const key = JSON.stringify([document, model.revision, nodes]);
  if (key === published) return publishing;
  published = key;
  publishing = publishing.then(async () => {
    if (key !== published) return;
    try {
      const { revision } = model;
      const selection = await publishSelection(client, {
        document,
        revision,
        node: nodes.at(-1),
        // The server takes so many. Nobody means each of more.
        others: nodes.slice(0, -1).slice(-99),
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
  const before = state.chat;
  save("assistant", { chat: chat?.id });
  if (before !== chat) {
    if (chat) follow(chat);
    tellWork(chat);
    set({ editing: undefined });
  }
  set({ chat, external: "", problem: undefined, browsing: false });
  if (before) release(before);
}
/** The conversations that this page listens to, with what ends it. */
const followed = new Map<Chat, () => void>();
function follow(chat: Chat) {
  if (followed.has(chat)) return;
  const tell = () => {
    if (chat === state.chat) tellWork(chat);
  };
  const stops = [
    chat.subscribe(() => {
      tell();
      advance(chat);
      release(chat);
    }),
    // The edit server can tell of the task after the last word of the agent.
    getSession().client.listen(tell),
  ];
  followed.set(chat, () => stops.forEach((stop) => stop()));
}
/** One that is not on the screen matters only as long as something waits for it. */
function release(chat: Chat) {
  if (chat === state.chat || state.queue.some((q) => q.after === chat)) return;
  followed.get(chat)?.();
  followed.delete(chat);
  chat.close();
}

/** What a conversation has open now, and the files that it is about. */
export function workOf(chat: Chat | undefined) {
  if (!chat) return;
  const { client } = getSession();
  const now = chat.getState();
  const task = openTask(client, now);
  const paths = task
    ? pathsOf(task)
    : now.running
      ? [now.turns.at(-1)?.selection?.path ?? ""].filter(Boolean)
      : [];
  return paths.length ? { task, paths, running: now.running } : undefined;
}
/** The files of an open task, those with changes first. */
export function pathsOf({ changes, attached }: Task) {
  const { documents } = getSession().client.state!;
  const all = [...changes.map((c) => c.document), ...attached];
  return [...new Set(all)].flatMap((d) => documents[d]?.path ?? []);
}
/** The work of a conversation, if all of it is on other screens than the open one. */
export function workElsewhere(chat: Chat | undefined) {
  const work = workOf(chat);
  return work?.paths.includes(getState().model.file) ? undefined : work;
}
/** Shows a screen, and says why if it cannot. */
export const goTo = (path: string) =>
  openScreen(path, undefined, true).then(
    () => true,
    (e: Error) => {
      tell(e.message, "error");
      return false;
    },
  );

/** Ends the work on a task, by the conversation that it belongs to if that is known. */
export function stopWork(task: Task) {
  const { client } = getSession();
  const now = state.chat?.getState();
  return now?.running && openTask(client, now)?.id === task.id
    ? state.chat!.cancel()
    : discardTask(client, task);
}

let screen = "";
/** The conversation of a draft comes with the screen that it is about. */
async function followScreen() {
  const { client, document } = getSession();
  if (document === screen || !client.state) return;
  screen = document;
  const task = client.state.tasks.find(
    (t) =>
      isActive(t) &&
      t.by.kind === "ai" &&
      t.approver === client.session &&
      t.attached.includes(document),
  );
  if (!task || state.external || workOf(state.chat)?.task?.id === task.id)
    return void (state.arriving && set({ arriving: false }));
  // The agent says which task it has a moment after it got it, but its session is known before.
  const about = () =>
    state.chats.find((c) => c.task === task.id || c.session === task.actor);
  if (!about()) {
    set({ arriving: true });
    await refreshChats();
    // Another screen is open by now, and its own call goes on.
    if (getSession().document !== document) return;
  }
  const chat = about();
  // `send` shows the one that it is just starting.
  if (chat && !state.sending) openChat(chat.id);
  set({ arriving: false });
}
/** Goes on with what an agent did for a window that is closed, in its conversation. */
export async function takeOver(task: Task) {
  await adoptTask(getSession().client, task);
  screen = "";
  await followScreen();
}
/** A draft that waits for review is locked again while the agent goes on with it. */
function tellWork(chat: Chat | undefined) {
  const now = chat?.getState();
  const agentTask = now?.running
    ? openTask(getSession().client, now)?.id
    : undefined;
  const agentStopping = now?.turns.at(-1)?.status === "stopping";
  const shown = getState();
  if (agentTask !== shown.agentTask || agentStopping !== !!shown.agentStopping)
    setStudio({ agentTask, agentStopping });
}
/** Sends what waits once the agent is done, unless the person stopped it. */
function advance(chat: Chat) {
  const { turns, running } = chat.getState();
  if (running || state.sending) return;
  const outcome = turns.at(-1)?.outcome;
  const well = outcome && ["review", "answered", "saved"].includes(outcome);
  const mine = state.queue.filter((q) => q.after === chat);
  // Nothing is lost, but the person has to look first. What is about another screen can go on.
  if (!well) putBack(mine.filter((q) => !q.fresh));
  const next = mine.find((q) => well || q.fresh);
  if (!next) return;
  unqueue(next.id);
  void send(next.prompt, { ...next, to: next.fresh ? undefined : chat }, () =>
    putBack([next]),
  );
}
/** Messages that cannot go on by themselves are text to send again. */
function putBack(items: readonly Queued[]) {
  if (!items.length) return;
  set({
    queue: state.queue.filter((q) => !items.includes(q)),
    draft: [...items.map((q) => q.prompt), state.draft]
      .filter(Boolean)
      .join("\n\n"),
    mentions: [...items.flatMap((q) => q.mentions), ...state.mentions],
    pictures: [...items.flatMap((q) => q.pictures), ...state.pictures],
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
    set({ queue: state.queue.filter((q) => q.after?.id !== id) });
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
export async function editTurn(turn: ChatTurn) {
  if (!state.chat || !(await backTo(turn))) return;
  set({ editing: turn.turn, draft: turn.prompt, ...again(state.chat, turn) });
  focusComposer();
}
/** A message is sent again about the screen that it was about. */
async function backTo({ selection }: ChatTurn) {
  const path = selection?.path;
  return !path || path === getState().model.file || goTo(path);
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
export async function retryTurn(turn: ChatTurn) {
  const { chat } = state;
  if (chat && (await backTo(turn)))
    return send(turn.prompt, {
      ...again(chat, turn),
      to: chat,
      replaces: turn.turn,
    });
}
/** Asks once more for everything a task was about, after the file changed under it. */
export async function retryTask(task: Task) {
  const { chat } = state;
  const turns = chat?.getState().turns.filter((t) => t.task === task.id) ?? [];
  const last = turns.at(-1);
  if (last && !(await backTo(last))) return;
  if (!chat || !turns.length) return send(task.summary, { again: true });
  const context = turns.map((turn) => again(chat, turn));
  // The node IDs of the old version mean something else now.
  const files = context
    .flatMap((c) => c.mentions)
    .filter((m) => m.kind === "file");
  return send(turns.map((t) => t.prompt).join("\n\n"), {
    mentions: files,
    pictures: context.flatMap((c) => c.pictures).slice(0, PICTURES_MAX),
    to: chat,
    again: true,
  });
}
export const PICTURES_MAX = 4;
export const openChat = (id: string) => {
  const known = [...followed.keys()].find((c) => c.id === id);
  if (state.chat?.id !== id) show(known ?? new Chat(getSession().client, id));
  else set({ external: "" });
};
export const newChat = () => show(undefined);

/** Loads what a chat needs and keeps the selection published. Call it once, after the store. */
export async function startAssistant() {
  let last = getState().selection.join();
  let timer = 0;
  onStudio(() => {
    void followScreen();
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
  screen = "";
  void followScreen();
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
  /** The conversation that it belongs to, or none for a new one. */
  to?: Chat;
  /** Where it was written, if that was before. */
  on?: Place;
};
let queued = 0;
/** Sends what is in the field. While the agent works, it waits there for its turn. */
export function sendDraft() {
  const { draft, mentions, pictures, editing } = state;
  const prompt = draft.trim();
  if (!prompt) return;
  // A changed message that has to wait is a new one.
  set({ draft: "", mentions: [], pictures: [], editing: undefined });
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
  {
    prompt,
    mentions,
    pictures,
  }: Pick<Queued, "prompt" | "mentions" | "pictures">,
  failed: () => void,
  replaces?: number,
) {
  const { chat, external, sending, asked } = state;
  remember(prompt);
  const on = placeNow();
  if ((!external && chat?.getState().running) || sending) {
    const fresh = sending
      ? !!asked && asked.path !== on.path
      : !!workElsewhere(chat);
    const after = sending ? undefined : chat;
    const next = { id: ++queued, prompt, mentions, pictures, on, after, fresh };
    return set({ queue: [...state.queue, next] });
  }
  const to = workElsewhere(chat) ? undefined : chat;
  return send(prompt, { mentions, pictures, replaces, to }, failed);
}
const placeNow = (): Place => ({
  path: getState().model.file,
  document: getSession().document,
  revision: getState().model.revision,
  layers: getState().model.layers,
  ids: meant(),
  others: others(),
  scope: state.scope,
  component: getState().component ?? null,
});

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
    const { document, seq } = await client.call("document.open", { path });
    // What the request says about the file is looked up in the state.
    await client.reached(seq);
    const at = targets.findIndex((t) => t.document === document.id);
    // The whole file, also where only a component of it was meant before.
    if (at < 0) targets.push({ document: document.id });
    else targets[at] = { document: document.id };
  }
  return { ...scope, targets };
}

/** The draft of another agent that this page reviews. The next request is about it. */
export const reviewed = (client: StudioClient, actor: string) =>
  client.state?.tasks.find(
    (t) =>
      t.actor === actor &&
      t.state === "submitted" &&
      t.approver === client.session,
  );

/** Sends a request with the scope on the screen, to the chat or to an agent elsewhere. */
export async function send(
  text: string,
  {
    mentions: named = [],
    pictures = [],
    replaces,
    again,
    to: chat,
    on: given,
  }: Sending = {},
  failed = () => {},
) {
  const prompt = text.trim();
  if (!prompt || state.sending) return;
  // What waited goes on with the present selection, unless another screen is open by now.
  const now = placeNow();
  const away = !!given && given.document !== now.document;
  const on = away ? given : now;
  const { path, ids, revision } = on;
  set({
    sending: true,
    problem: undefined,
    browsing: false,
    asked: { path, ids, revision },
  });
  let started: Chat | undefined = chat;
  const before = state.chat;
  try {
    const { client } = getSession();
    const { external } = state;
    // The agent has to find what was changed by hand a moment ago, and so has the picture before.
    if (!away) await settleEdits();
    // A draft that was saved or discarded a moment ago is not what this goes on with.
    await client.caughtUp();
    const { selection, others, tidy } = away
      ? await publishFor(on, prompt)
      : { selection: await publishNow(), others: on.others };
    const open = chat && !external && openTask(client, chat.getState());
    if (!open && !away) await keepPicture();
    const scope = permissions(
      { scope: on.scope, selection, component: on.component },
      on.document,
    );
    const wide = await widen(scope, open ? [] : named);
    // An open request keeps its permissions. The agent can ask for more.
    const writable = open ? open.targets : wide.targets;
    const pathOf = (document: string) =>
      client.state?.documents[document]?.path;
    const mentions = [...others, ...(away ? named : upToDate(named))].map(
      (m) =>
        m.kind === "file"
          ? { ...m, write: writable.some((t) => pathOf(t.document) === m.path) }
          : m,
    );
    const extras = {
      mentions,
      images: pictures.map((p) => p.source),
      replaces,
      again,
      tidy,
    };
    // More can have changed since, or this is about another screen.
    if (open) await settleEdits();
    if (!away) {
      const { model, source } = getState();
      extras.tidy = tidyFor(prompt, model, source, meant());
    }
    if (external) {
      const points = mentions.map((m) =>
        m.kind === "file" ? m.path : `${m.label ?? m.name} (${m.node})`,
      );
      const summary = [prompt, points.join(", ")].filter(Boolean).join(" — ");
      const context = extras.tidy && tidyContext(extras.tidy);
      const waits = reviewed(client, external);
      if (waits) {
        await settleEdits();
        await askForMore(client, waits, summary, context);
      } else
        await delegateTask(client, {
          ...{ summary, context },
          ...{ actor: external, scope: wide },
        });
    } else if (chat) await chat.send(prompt, wide, extras);
    else {
      const typing = document.activeElement?.id === composer;
      started = await startChat(client, { prompt, scope: wide, ...extras });
      // What was asked for another screen is found there. See `followScreen`.
      const stays = !away && state.chat === before;
      if (getSession().document === on.document || stays) {
        show(started);
        if (state.ask?.since) setAsk({ since: 1 });
        // The conversation has a field of its own.
        if (typing) focusComposer();
      } else follow(started);
    }
  } catch (e) {
    failed();
    set({ problem: problemOf(e) });
  } finally {
    if (lent) {
      lent = false;
      published = "";
      void publish();
    }
    const joins = (q: Queued) =>
      !q.after || (q.fresh && !!started && started !== q.after);
    const queue = state.queue.map((q) =>
      // What was written for the same screen goes on with this conversation.
      started && joins(q)
        ? { ...q, after: started, fresh: q.on.path !== path }
        : q,
    );
    const lost = started ? [] : queue.filter((q) => !q.after);
    set({ sending: false, queue });
    putBack(lost);
    void refreshChats();
    if (started) {
      advance(started);
      release(started);
    }
    // Its screen can have opened while the agent was not known to have the request.
    if (away && getSession().document === on.document) {
      screen = "";
      void followScreen();
    }
    for (const waited of [...followed.keys()]) advance(waited);
  }
}
/** Tells the agent what was selected when the request was written on another screen. */
async function publishFor(on: Place, prompt: string) {
  const { client } = getSession();
  const { document, path } = on;
  lent = true;
  await publishing;
  const now = await client.call("document.preview", { document });
  const { revision } = now;
  // The agent can have gone on with it since.
  const model = readModel(now.model, now.source);
  const found =
    revision === on.revision ? undefined : matchLayers(on.layers, model.layers);
  const nameNow = (id: string) => (found ? found.get(id)?.to : id);
  const last = on.ids.at(-1);
  const node = last && nameNow(last);
  if (last && !node)
    throw new Error(
      `What this request was about is not in ${nameOf(path)} any more. Open it and send it again.`,
    );
  const selection = await publishSelection(client, {
    document,
    revision,
    node,
  });
  const others = on.others.flatMap((m): Mention[] => {
    const to = m.kind === "layer" ? nameNow(m.node) : undefined;
    return m.kind === "layer" && to ? [{ ...m, node: to }] : [];
  });
  const about = on.ids.flatMap((id) => nameNow(id) ?? []);
  const { component } = on;
  const shown = viewOf(model, { component: component ?? undefined });
  return { selection, others, tidy: tidyFor(prompt, shown, now.source, about) };
}
async function publishNow() {
  await publish();
  return state.selection;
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
