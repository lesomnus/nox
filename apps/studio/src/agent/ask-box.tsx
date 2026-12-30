import { useEffect, useRef, useState } from "react";
import { ActivityDots, Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import {
  cancelChat,
  describeChanges,
  discardTask,
  openTask,
  type Chat,
  type ChatTurn,
  type TaskWithDrafts,
} from "../client";
import { useChat } from "../client/react";
import { Anchored } from "../canvas/anchored";
import {
  dom,
  nodeOf,
  nodesOf,
  rectOf,
  union,
  useGeometry,
  useMeasured,
} from "../canvas/dom";
import { selectionRect } from "../canvas/view";
import { Glyph } from "../icons";
import {
  nodesOfMark,
  useMarked,
  useMarksShown,
  useRuleWords,
} from "../state/marks";
import {
  getSession,
  holderOf,
  layerById,
  nameOf,
  nameOfLayer,
  notify,
  useStudio,
} from "../state/store";
import { useDisconnected } from "../toolbar/connection";
import { MarksToggle } from "./banner";
import { ChangeInBox } from "./change-card";
import { Inline, Markdown } from "./markdown";
import { firstSentence } from "./prose";
import {
  idsNow,
  openRequest,
  statusOf,
  TurnClock,
  useRecall,
} from "./progress";
import {
  askId,
  closeAsk,
  getAssistant,
  goTo,
  inspect,
  sendAsk,
  setAsk,
  showAssistant,
  unqueue,
  useAssistant,
  useComponent,
  workElsewhere,
} from "./state";
import { actionsFor, suggestionsFor } from "./suggestions";
import { useTidySuggestion } from "./tidy";
import { TICK_FIRST, useUnanswered } from "./reach";
import { asksToSave, isNothing, SaveButton, TypeErrors } from "./type-errors";
import {
  Actions,
  countOf,
  Foreign,
  isMine,
  isAsking,
  needsRun,
  screenOf,
  textsOf,
  RunCard,
  saveDraft,
  ScopeRequest,
  StopButton,
  useServer,
  yoursOf,
} from "./task-card";

/** A request next to the layers it is about, with the answer in the same place. */
export function AskBox() {
  const open = useAssistant((s) => !!s.ask);
  const design = useStudio((s) => s.mode === "design");
  const chat = useAssistant((s) => s.chat);
  if (!open || !design) return null;
  // The field stays the same element when the first message begins a conversation.
  return <Box chat={chat} />;
}

const nothing = {
  getState: () => none,
  subscribe: () => () => {},
};
const none = { turns: [], running: false, connected: true };

function Box({ chat }: { chat: Chat | undefined }) {
  const { turns, running } = useChat((chat ?? nothing) as Chat);
  // Follows the task, which the chat reads from the server.
  useServer();
  const { since } = useAssistant((s) => s.ask)!;
  const sending = useAssistant((s) => s.sending);
  const arriving = useAssistant((s) => s.arriving);
  const asked = useAssistant((s) => s.asked);
  const selection = useStudio((s) => s.selection);
  // The layers of a new version have other elements.
  useStudio((s) => s.model.revision);
  const file = useStudio((s) => s.model.file);
  useGeometry();
  const last: ChatTurn | undefined = turns.at(-1);
  // What another screen waits for is not about anything here.
  const begins = sending && !!asked && asked.path !== file;
  // A request about this screen that is just starting has no conversation yet.
  const other = workElsewhere(chat);
  const away = sending && !begins ? undefined : other;
  const task =
    chat && !other ? openTask(getSession().client, chat.getState()) : undefined;
  const works = !away && !begins && !arriving && (running || sending);
  const here = !last?.selection?.path || last.selection.path === file;
  const answered =
    !!last &&
    here &&
    !away &&
    since !== undefined &&
    last.turn >= since &&
    !works &&
    !task;
  // A finished request stays where it was asked. A new one is about the selection.
  const about =
    asked?.path === file && (works || task)
      ? idsNow(asked.ids, asked.revision)
      : undefined;
  const nodes = (about ?? selection).map((id) => nodeOf(id));
  const area = () => {
    const found = nodes.flatMap((node) => (node ? [rectOf(node)] : []));
    return about && found.length ? union(found) : selectionRect();
  };
  const phase = works ? "working" : task ? "review" : "idle";
  return (
    <Anchored
      className="ask"
      aria-label="Ask the assistant"
      data-phase={phase}
      area={area}
      on={nodes}
      clear
      onKeyDown={(e) => {
        // The browser has a use for it as well.
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")
          return e.preventDefault();
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.stopPropagation();
        if (getAssistant().inspected) inspect(undefined);
        else leave();
      }}
    >
      <Head task={works ? undefined : task} />
      {arriving ? (
        // The draft of this screen comes in a moment, and nobody means to save another one here.
        <p className="ask-status">
          <ActivityDots className="working-dots" />
          <span role="status">Opening the draft of this screen…</span>
        </p>
      ) : (
        away && <Elsewhere {...away} />
      )}
      {works ? (
        <Working turn={running ? last : undefined} chat={chat} task={task} />
      ) : task ? (
        isMine(task) ? (
          <Review turn={last} task={task} />
        ) : (
          <Foreign task={task} />
        )
      ) : (
        answered && last && <Answer turn={last} />
      )}
      {task && <ChangeInBox />}
      <Waiting />
      <Field
        works={works || arriving}
        task={task}
        waits={begins || !!away?.running}
      />
    </Anchored>
  );
}
/** A draft of another screen, which is named with everything that can be done about it. */
function Elsewhere({
  task,
  paths,
  running,
}: NonNullable<ReturnType<typeof workElsewhere>>) {
  return (
    <div className="ask-away" role="group" aria-label="On another screen">
      <span>
        {running && <ActivityDots className="working-dots" />}
        {running || !task
          ? `The agent works on ${paths.map(nameOf).join(", ")}`
          : countOf(task)}
      </span>
      <Actions>
        {(act) => (
          <>
            <Button type="button" onClick={() => goTo(paths[0])}>
              Go to {screenOf(paths[0])}
            </Button>
            {task && isMine(task) && !running && !isAsking(task) && (
              <SaveButton
                task={task}
                title={`Save this draft to ${paths.map(nameOf).join(", ")}`}
                save={act(() => saveDraft(task))}
              />
            )}
            {task && isMine(task) && !running && (
              <Button
                type="button"
                title={`Discard the draft in ${paths.map(nameOf).join(", ")}`}
                onClick={act(() => discardTask(getSession().client, task))}
              >
                Discard
              </Button>
            )}
          </>
        )}
      </Actions>
    </div>
  );
}
function leave() {
  inspect(undefined);
  closeAsk();
  dom.viewport?.focus();
}

/** What “this” means in the next message. */
function Head({ task }: { task?: TaskWithDrafts }) {
  const names = useStudio((s) =>
    s.selection
      .flatMap((id) => {
        const layer = layerById(s, id);
        return layer ? [nameOfLayer(layer)] : [];
      })
      .join(", "),
  );
  const count = useStudio((s) => s.selection.length);
  const file = useStudio((s) => nameOf(s.model.file));
  const about = useComponent();
  const component = useAssistant((s) => (s.scope.whole ? undefined : about));
  return (
    <header>
      <Glyph name="agent" size={14} />
      <b title={names}>
        {count > 1 ? `${count} layers` : names || "The whole screen"}
      </b>
      <small
        title={
          component
            ? `The agent may change ${component} in ${file}`
            : `The agent may change all of ${file}`
        }
      >
        in {component ?? file}
      </small>
      {task && <MarksToggle />}
      <Button
        type="button"
        className="icon-button"
        aria-label="Open the conversation"
        title="Open the conversation"
        onClick={showAssistant}
      >
        <Glyph name="chats" size={14} />
      </Button>
      <Button
        type="button"
        className="icon-button"
        aria-label="Close the request"
        title="Close (Esc). The agent goes on."
        onClick={leave}
      >
        <CloseIcon size={12} />
      </Button>
    </header>
  );
}

function Working({
  turn,
  chat,
  task,
}: {
  /** None while the request is on its way. */
  turn: ChatTurn | undefined;
  chat: Chat | undefined;
  task: TaskWithDrafts | undefined;
}) {
  const last = turn?.parts.at(-1);
  const asking = !!turn && (!!openRequest(turn) || turn.waitsSince !== null);
  const streams = !!turn?.thought.trim() || last?.type === "text";
  return (
    <>
      <p className="ask-status">
        <ActivityDots className="working-dots" />
        {/* Text that is being written would be read out word by word. */}
        <span
          role="status"
          aria-live={streams ? "off" : "polite"}
          data-asks={asking ? "" : undefined}
        >
          {turn ? statusOf(turn) : "Starting…"}
        </span>
        {turn && <TurnClock turn={turn} />}
        {turn && chat && (
          <StopButton
            asks={!!task?.expansion}
            stopping={turn.status === "stopping"}
            onClick={() => {
              // This button goes away, and the next request is written there.
              document.getElementById(askId)?.focus();
              return cancelChat(chat);
            }}
          />
        )}
      </p>
      {task?.expansion && (
        <div className="ask-body">
          <ScopeRequest task={task} />
        </div>
      )}
    </>
  );
}

const textOf = ({ parts }: ChatTurn) => {
  const last = parts.filter((p) => p.type === "text").at(-1);
  return last?.type === "text" ? last.text : "";
};
/** The first sentence of an answer, which has to leave room for the canvas. */
function Summary({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const { first, more } = firstSentence(text);
  const button = more && (
    <button
      type="button"
      className="ask-more"
      data-nox-focus-ring=""
      aria-expanded={all}
      onClick={() => setAll(!all)}
    >
      {all ? "less" : "more"}
    </button>
  );
  return (
    <div className="ask-text" data-all={all ? "" : undefined}>
      {all ? (
        <>
          <Markdown text={text} />
          {button}
        </>
      ) : (
        <p>
          <Inline text={first} /> {button}
        </p>
      )}
    </div>
  );
}
/** Whether there is a mark on the canvas to click. */
function useMarksDrawn() {
  const marked = useMarked();
  const shown = useMarksShown();
  const drawn = useMeasured(() =>
    marked.some((m) => nodesOfMark(m).some((id) => nodesOf(id).length)) ? 1 : 0,
  );
  return shown && drawn > 0;
}
/** So many changes are in the box, which has to leave room for the canvas. */
const TOLD = 4;
/** What a draft changed, where nothing on the canvas can show it. */
function InWords({ task }: { task: TaskWithDrafts }) {
  const rules = useRuleWords(task);
  const documents = useServer()?.documents;
  const all = task.changes.flatMap((changes) => {
    const path = documents?.[changes.document]?.path ?? changes.file;
    const words = rules.get(path) ?? describeChanges(changes);
    return words.map((text) => `${text} in ${nameOf(path)}`);
  });
  if (!all.length) return null;
  const more = all.length > TOLD + 1 ? all.length - TOLD : 0;
  return (
    <ul className="change-lines" aria-label="Changes in this draft">
      {(more ? all.slice(0, TOLD) : all).map((text) => (
        <li key={text}>{text}</li>
      ))}
      {more > 0 && <li>{more} more</li>}
    </ul>
  );
}
function Review({
  turn,
  task,
}: {
  turn: ChatTurn | undefined;
  task: TaskWithDrafts;
}) {
  const { execution } = task;
  const unanswered = useUnanswered(task);
  const inspected = useAssistant((s) => s.inspected);
  const files = [...new Set(task.changes.map((c) => nameOf(c.file)))];
  const pointed = useMarksDrawn();
  return (
    <>
      <div className="ask-body">
        {turn && !inspected && textOf(turn) && (
          <Summary key={turn.turn} text={textOf(turn)} />
        )}
        {turn?.outcome === "stopped" && (
          <p className="card-hint">
            Stopped before you answered. This is what was done so far.
          </p>
        )}
        {!pointed && !needsRun(task) && <InWords task={task} />}
        <RunCard task={task} />
        <TypeErrors task={task} read={() => textsOf(task)} />
      </div>
      <div className="ask-decide" role="group" aria-label="This draft">
        <Actions>
          {(act) => (
            <>
              <SaveButton
                task={task}
                primary={execution !== "pending"}
                disabled={execution === "denied" || unanswered}
                title={
                  execution === "denied"
                    ? "Saved code runs. Allow it first."
                    : unanswered
                      ? `Saved code runs. ${TICK_FIRST}.`
                      : `Save this draft to ${files.join(", ")} (Ctrl+Enter)`
                }
                save={act(async () => {
                  await saveDraft(task);
                  leave();
                })}
              />
              <Button
                type="button"
                title={
                  yoursOf(task)
                    ? `Discards the ${yoursOf(task)} as well`
                    : undefined
                }
                onClick={act(async () => {
                  await discardTask(getSession().client, task);
                  leave();
                })}
              >
                Discard
              </Button>
              {!needsRun(task) && (
                <small>
                  {isNothing(task) ? "Nothing left to save. " : ""}
                  {yoursOf(task)
                    ? `Includes ${yoursOf(task)}`
                    : pointed && "Click a mark to see one change"}
                  {task.rebased > 0 && " · On the version saved outside"}
                </small>
              )}
            </>
          )}
        </Actions>
      </div>
    </>
  );
}

/** What came of a request that left no draft. */
function Answer({ turn }: { turn: ChatTurn }) {
  const error = turn.parts.filter((p) => p.type === "error").at(-1);
  const text =
    turn.outcome === "review" || turn.outcome === "saved" ? "" : textOf(turn);
  if (error?.type === "error")
    return (
      <p className="card-problem" role="alert">
        {error.message}
      </p>
    );
  // These are words of Studio, which are short enough to be shown whole.
  if (turn.outcome === "cancelled")
    return (
      <div className="ask-text">
        <p>Stopped. Nothing was changed.</p>
      </div>
    );
  return text ? <Summary key={turn.turn} text={text} /> : null;
}

function Waiting() {
  const queue = useAssistant((s) => s.queue);
  const file = useStudio((s) => s.model.file);
  if (!queue.length) return null;
  return (
    <ul className="queue" aria-label="Waiting requests">
      {queue.map(({ id, prompt, on }) => (
        <li key={id}>
          <span title={prompt}>{prompt}</span>
          <small>
            {on.path === file ? "Next" : `Next · ${nameOf(on.path)}`}
          </small>
          <button
            type="button"
            data-nox-focus-ring=""
            aria-label={`Take back “${prompt}”`}
            onClick={() => unqueue(id)}
          >
            <CloseIcon size={10} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One field for the first request, for the next one while the agent works, and to refine a draft. */
function Field({
  works,
  task,
  waits,
}: {
  works: boolean;
  task: TaskWithDrafts | undefined;
  /** The agent is at work on another screen first. */
  waits: boolean;
}) {
  const { text } = useAssistant((s) => s.ask)!;
  const problem = useAssistant((s) => s.problem);
  const offline = useDisconnected();
  const holder = useStudio(holderOf);
  const model = useStudio((s) => s.model);
  const selection = useStudio((s) => s.selection);
  const field = useRef<HTMLTextAreaElement>(null);
  const setText = (text: string) => setAsk({ text });
  const recall = useRecall(text, setText);
  useEffect(() => {
    // A click next to an empty box puts it away, like a menu.
    if (text.trim() || works || task) return;
    const { viewport } = dom;
    const away = (e: PointerEvent) => e.button === 0 && closeAsk();
    viewport?.addEventListener("pointerdown", away);
    return () => viewport?.removeEventListener("pointerdown", away);
  }, [!text.trim(), works, !task]);

  const tidy = useTidySuggestion(selection);
  const actions = actionsFor(text);
  const chips = actions
    ? actions.map((a) => ({ ...a, label: `/${a.name}`, detail: a.text }))
    : text || works || task
      ? []
      : [
          ...suggestionsFor(
            selection.flatMap(
              (id) => model.layers.find((l) => l.id === id) ?? [],
            ),
          ),
          ...tidy,
        ].map((s) => ({ ...s, label: s.text, detail: "" }));
  const blocked = offline
    ? "Studio is disconnected."
    : holder && !holder.mine
      ? `${holder.label} has this file now.`
      : undefined;
  const submit = (prompt: string) => {
    if (!prompt.trim() || blocked) return;
    void sendAsk(prompt);
    field.current?.focus();
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(actions?.[0]?.text ?? text);
      }}
    >
      {(problem ?? blocked) && (
        <p className="card-problem" role="alert">
          {problem ?? blocked}
        </p>
      )}
      <div className="ask-field">
        <textarea
          ref={field}
          id={askId}
          rows={1}
          aria-label="Ask about the selection"
          placeholder={
            works
              ? "Say what comes next…"
              : task
                ? "Refine…"
                : "Change this… / for actions"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter also ends the composition of a Korean or Japanese word.
            if (e.nativeEvent.isComposing) return;
            if (recall(e.key)) return e.preventDefault();
            if (e.key === "Tab" && actions?.length && !e.shiftKey) {
              e.preventDefault();
              return setText(actions[0].text);
            }
            if (e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            if (
              (e.ctrlKey || e.metaKey) &&
              task &&
              isMine(task) &&
              !works &&
              !text.trim()
            ) {
              // The button asks whether it should be saved like this.
              if (asksToSave(task) && !isAsking(task))
                return e.currentTarget
                  .closest(".ask")
                  ?.querySelector<HTMLElement>("[data-save]")
                  ?.click();
              return void (
                isAsking(task) ||
                saveDraft(task).then(leave, (e: Error) =>
                  notify(e.message, "error"),
                )
              );
            }
            e.currentTarget.form?.requestSubmit();
          }}
        />
        <Button
          type="submit"
          variant="solid"
          className="composer-send primary"
          aria-label="Send the request"
          title={
            blocked ??
            (works || waits ? "Send when it is done" : "Send (Enter)")
          }
          disabled={!text.trim() || !!blocked}
        >
          <Glyph name="send" size={14} />
        </Button>
      </div>
      {chips.length > 0 && (
        <ul
          className="ask-chips"
          aria-label={actions ? "Actions" : "Ideas for the selection"}
          data-list={actions ? "" : undefined}
        >
          {chips.map(({ label, detail, glyph, text }) => (
            <li key={label}>
              <button
                type="button"
                data-nox-focus-ring=""
                onClick={() => submit(text)}
              >
                <Glyph name={glyph} size={12} />
                {label}
                {detail && <span>{detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
