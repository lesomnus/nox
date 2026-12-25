import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityDots, Button, ScrollArea } from "@lesomnus/nox";
import {
  aiTasks,
  isActive,
  taskOfTurn,
  taskPhase,
  type Chat,
  type ChatPart,
  type ChatSelection,
  type ChatTurn,
} from "../client";
import { useChat } from "../client/react";
import { speakerOf } from "../state/speaker";
import { Glyph } from "../icons";
import { Inline, Markdown } from "./markdown";
import { refreshChats, send, useAssistant } from "./state";
import { isMine, TaskCard, useServer } from "./task-card";

type ToolPart = Extract<ChatPart, { type: "tool" }>;

/** Scrolls with the newest message until the person scrolls up. */
export function Thread({
  children,
  label,
}: {
  children: React.ReactNode;
  label: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || !content.current) return;
    const down = () => {
      if (follow.current) pane.scrollTop = pane.scrollHeight;
    };
    const sizes = new ResizeObserver(down);
    sizes.observe(content.current);
    sizes.observe(pane);
    down();
    return () => sizes.disconnect();
  }, []);
  return (
    <ScrollArea
      viewportRef={viewport}
      scrollbarLabel="Scroll conversation"
      className="thread"
      onScroll={(e) => {
        const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 40;
      }}
    >
      <div ref={content} role="log" aria-label={label}>
        {children}
      </div>
    </ScrollArea>
  );
}

export function Conversation({ chat }: { chat: Chat }) {
  const state = useChat(chat);
  const server = useServer();
  const { turns, running } = state;
  useEffect(() => void refreshChats(), [running]);
  const cards = turns.map((turn) => server && taskOfTurn(server, turns, turn));
  return (
    <Thread label="Conversation">
      {turns.map((turn, index) => {
        // A task goes on over several messages. Its card is under the last one.
        const task = cards[index];
        const last = !cards.slice(index + 1).includes(task);
        return (
          <Turn
            key={turn.turn}
            turn={turn}
            latest={index === turns.length - 1}
            canRetry={!state.running}
          >
            {task && last && <TaskCard task={task} />}
          </Turn>
        );
      })}
      <OtherTasks known={cards.map((t) => t?.id)} />
    </Thread>
  );
}

/** Results that wait for this person and belong to no message on the screen. */
export function OtherTasks({ known }: { known: (string | undefined)[] }) {
  const server = useServer();
  if (!server) return null;
  return aiTasks(server)
    .filter((t) => isActive(t) && isMine(t) && !known.includes(t.id))
    .map((task) => (
      <article key={task.id} className="turn">
        <p className="turn-divider">
          {speakerOf(task.by.label)} · {task.summary}
        </p>
        <TaskCard task={task} note />
      </article>
    ));
}

export function Request({
  text,
  selection,
}: {
  text: string;
  selection?: ChatSelection | null;
}) {
  return (
    <div className="request">
      {selection?.name && (
        <small title={selection.path}>
          <Glyph name={selection.name} size={12} />
          {selection.name}
          {selection.component && ` in ${selection.component}`}
        </small>
      )}
      <p>{text}</p>
    </div>
  );
}

const endings: Partial<Record<NonNullable<ChatTurn["outcome"]>, string>> = {
  cancelled: "Stopped. Nothing was changed.",
  interrupted: "Studio restarted during this request. Its draft was discarded.",
};
function Turn({
  turn,
  latest,
  canRetry,
  children,
}: {
  turn: ChatTurn;
  latest: boolean;
  canRetry: boolean;
  children?: React.ReactNode;
}) {
  const { parts, prompt, selection, status, outcome } = turn;
  const running = status !== "done";
  const busy = parts.some((p) => p.type === "tool" && p.state === "running");
  const ending = outcome && endings[outcome];
  return (
    <article className="turn">
      <Request text={prompt} selection={selection} />
      {groups(parts).map((group, index) =>
        Array.isArray(group) ? (
          <Lookups key={index} parts={group} />
        ) : group.type === "text" ? (
          <Markdown key={index} text={group.text} />
        ) : group.type === "tool" ? (
          <Edit key={group.call} part={group} open={latest} />
        ) : (
          <div key={index} className="turn-error" role="alert">
            <Glyph name="alert" size={14} />
            <div>
              <strong>This did not work</strong>
              <p>{group.message}</p>
              {latest && canRetry && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => send(prompt)}
                >
                  Try again
                </Button>
              )}
            </div>
          </div>
        ),
      )}
      {running && !busy && (
        <p className="card-line" role="status">
          <ActivityDots className="working-dots" />
          {status === "waiting" ? "Starting…" : "Thinking…"}
        </p>
      )}
      {children}
      {!children && ending && <p className="card-line">{ending}</p>}
    </article>
  );
}

const alone = new Set(["studio_edit", "studio_request_scope"]);
/** Edits stand on their own. Reading and checking between them is one line. */
function groups(parts: ChatPart[]) {
  const result: (ChatPart | ToolPart[])[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    if (part.type !== "tool" || alone.has(part.name)) result.push(part);
    else if (Array.isArray(last)) last.push(part);
    else result.push([part]);
  }
  return result;
}

function Row({
  state,
  title,
  open: initial,
  children,
}: {
  state: ToolPart["state"];
  title: React.ReactNode;
  open?: boolean;
  children?: React.ReactNode;
}) {
  const [chosen, setChosen] = useState<boolean>();
  const open = !!children && (chosen ?? !!initial);
  return (
    <div className="tool" data-state={state}>
      <button
        type="button"
        data-nox-focus-ring=""
        aria-expanded={children ? open : undefined}
        disabled={!children}
        onClick={() => setChosen(!open)}
      >
        {state === "running" ? (
          <ActivityDots className="working-dots" />
        ) : (
          <Glyph name={state === "failed" ? "alert" : "check"} size={14} />
        )}
        <span>{title}</span>
        {children && <Glyph name="chevron" size={12} />}
      </button>
      {open && <div className="tool-detail">{children}</div>}
    </div>
  );
}

function Edit({ part, open }: { part: ToolPart; open: boolean }) {
  const { state, title, steps = [], detail } = part;
  const several = steps.length > 1;
  if (part.name === "studio_request_scope")
    return <Row state={state} title={detail ? `${title} ${detail}.` : title} />;
  return (
    <Row
      state={state}
      open={open}
      title={several ? title : <Inline text={steps[0] ?? title} />}
    >
      {(several || detail) && (
        <>
          {detail && <p className="tool-problem">{detail}</p>}
          {several && (
            <ul>
              {steps.map((step, index) => (
                <li key={index}>
                  <Inline text={step} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Row>
  );
}

function Lookups({ parts }: { parts: ToolPart[] }) {
  const running = parts.find((p) => p.state === "running");
  const failed = parts.some((p) => p.state === "failed");
  const line = (p: ToolPart) =>
    p.detail ? `${p.title}. ${p.detail}` : p.title;
  if (parts.length === 1)
    return <Row state={parts[0].state} title={line(parts[0])} />;
  return (
    <Row
      state={running ? "running" : failed ? "failed" : "done"}
      title={running?.title ?? `Looked around in ${parts.length} steps`}
    >
      <ul>
        {parts.map((part) => (
          <li key={part.call} data-state={part.state}>
            {line(part)}
          </li>
        ))}
      </ul>
    </Row>
  );
}

/** The requests somebody else's agent got from this page. */
export function ExternalThread() {
  const actor = useAssistant((s) => s.external);
  const server = useServer();
  const tasks = server ? aiTasks(server).reverse() : [];
  const own = tasks.filter((t) => t.actor === actor);
  const session = server?.sessions[actor];
  const label = session?.label ?? own.at(-1)?.by.label ?? "The agent";
  return (
    <Thread label={`Requests to ${label}`}>
      {!own.length && (
        <div className="empty">
          <h3>Hand a request to {label}</h3>
          <p>
            It gets the file with the permissions below, and you review what it
            did here.
          </p>
        </div>
      )}
      {own.map((task) => (
        <article key={task.id} className="turn">
          <Request text={task.summary} />
          {taskPhase(task) === "working" && !task.changes.length && (
            <p className="card-line" role="status">
              <ActivityDots className="working-dots" />
              {label} has the file
            </p>
          )}
          <TaskCard task={task} note />
        </article>
      ))}
      {!session && (
        <p className="card-line">{label} is not connected any more.</p>
      )}
      <OtherTasks known={own.map((t) => t.id)} />
    </Thread>
  );
}
