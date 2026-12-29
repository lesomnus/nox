import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityDots, Button, Dialog, ScrollArea } from "@lesomnus/nox";
import {
  aiTasks,
  isActive,
  pictureUrl,
  taskOfTurn,
  taskPhase,
  type Chat,
  type ChatPart,
  type ChatSelection,
  type ChatTurn,
  type Mention,
  type Places,
  type Usage,
} from "../client";
import { useChat } from "../client/react";
import { speakerOf } from "../state/speaker";
import { Glyph } from "../icons";
import { Inline, Markdown } from "./markdown";
import { reveal } from "../canvas/view";
import {
  firstSentence,
  isHandedIn,
  latestThought,
  tellingParts,
} from "./prose";
import {
  getState,
  hover,
  layerById,
  notify,
  selectAll,
  useStudio,
} from "../state/store";
import { Elapsed, idsNow, tookText } from "./progress";
import { editTurn, refreshChats, retryTurn, useAssistant } from "./state";
import { costOf } from "./cost";
import { isMine, leftNothing, TaskCard, useServer } from "./task-card";

type ToolPart = Extract<ChatPart, { type: "tool" }>;

/** Scrolls with the newest message until the person scrolls up. */
export function Thread({
  children,
  label,
  latest,
}: {
  /** Another value brings the newest message into view, wherever the person was. */
  latest?: number;
  children: React.ReactNode;
  label: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  /** Where the pane was, to tell which way it went. */
  const last = useRef(0);
  /** How high all of it was then. */
  const height = useRef(0);
  const [behind, setBehind] = useState(false);
  /** When the person last did something here that can scroll. */
  const touched = useRef(-Infinity);
  const touch = () => (touched.current = performance.now());
  const down = () => {
    const pane = viewport.current;
    if (!pane) return;
    height.current = pane.scrollHeight;
    if (follow.current) pane.scrollTop = pane.scrollHeight;
  };
  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || !content.current) return;
    const sizes = new ResizeObserver(down);
    sizes.observe(content.current);
    sizes.observe(pane);
    return () => sizes.disconnect();
  }, []);
  const toEnd = () => {
    follow.current = true;
    setBehind(false);
    down();
  };
  useLayoutEffect(toEnd, [latest]);
  return (
    <div
      className="thread-area"
      onWheel={(e) => {
        // More text can come before the browser tells that the pane has moved.
        if (e.deltaY < 0 && viewport.current?.scrollTop) follow.current = false;
      }}
      onKeyDownCapture={touch}
      onTouchMoveCapture={touch}
      onPointerDownCapture={touch}
      onPointerMoveCapture={(e) => e.buttons && touch()}
    >
      <ScrollArea
        viewportRef={viewport}
        scrollbarLabel="Scroll conversation"
        className="thread"
        onScroll={(e) => {
          const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
          // The event can come after the text has grown, which nobody did by scrolling.
          if (scrollHeight - scrollTop - clientHeight < 40)
            follow.current = true;
          else if (scrollTop < last.current) {
            // Text that got shorter moves the pane up as well, and more can have come since. If
            // the text is the same, somebody scrolled, also without a key or a pointer, as the
            // search of the browser does.
            if (
              scrollHeight === height.current ||
              performance.now() - touched.current < 1000
            )
              follow.current = false;
            down();
          }
          last.current = scrollTop;
          setBehind(!follow.current);
        }}
      >
        <div ref={content} role="log" aria-label={label}>
          {children}
        </div>
      </ScrollArea>
      {behind && (
        <Button
          type="button"
          className="to-latest"
          aria-label="Go to the latest message"
          title="Go to the latest message"
          onClick={toEnd}
        >
          <Glyph name="down" size={14} />
        </Button>
      )}
    </div>
  );
}

export function Conversation({ chat }: { chat: Chat }) {
  const state = useChat(chat);
  const server = useServer();
  const { turns, running } = state;
  useEffect(() => void refreshChats(), [running]);
  const cards = turns.map((turn) => server && taskOfTurn(server, turns, turn));
  return (
    <Thread label="Conversation" latest={turns.at(-1)?.turn}>
      {/* The newest answer is at the end, where this would hide it. */}
      <OtherTasks known={cards.map((t) => t?.id)} />
      {turns.map((turn, index) => {
        // A task goes on over several messages. Its card is under the last one.
        const task = cards[index];
        const last = !cards.slice(index + 1).includes(task);
        return (
          <Turn
            key={turn.turn}
            chat={chat.id}
            turn={turn}
            saved={task?.state === "committed"}
            latest={index === turns.length - 1}
            canRetry={!state.running}
          >
            {task && last && !leftNothing(task) && (
              <TaskCard task={task} answered={turn.outcome === "answered"} />
            )}
          </Turn>
        );
      })}
    </Thread>
  );
}

/**
 * Results that wait for this person and belong to no message on the screen. Next to a conversation
 * each is one line, because this one is what the person reads.
 */
export function OtherTasks({ known }: { known: (string | undefined)[] }) {
  const server = useServer();
  if (!server) return null;
  return aiTasks(server)
    .filter((t) => isActive(t) && isMine(t) && !known.includes(t.id))
    .map((task) => (
      <article key={task.id} className="turn">
        <details className="other-task" open={!known.length}>
          <summary className="turn-divider">
            {speakerOf(task.by.label)} · {task.summary}
          </summary>
          <TaskCard task={task} note />
        </details>
      </article>
    ));
}

export function Request({
  text,
  selection,
  mentions = [],
  pictures = [],
  children,
}: {
  text: string;
  selection?: ChatSelection | null;
  mentions?: Mention[];
  /** Addresses of attached pictures. */
  pictures?: string[];
  children?: React.ReactNode;
}) {
  return (
    <div className="request-area">
      <div className="request">
        {pictures.length > 0 && (
          <div className="pictures">
            {pictures.map((url, index) => (
              <Picture
                key={url}
                url={url}
                label={`Attached picture ${index + 1}`}
              />
            ))}
          </div>
        )}
        {selection?.name && (
          <small title={selection.path}>
            <Glyph name={selection.name} size={12} />
            {selection.label ?? selection.name}
            {selection.component && ` in ${selection.component}`}
          </small>
        )}
        {mentions.map((m) => (
          <small key={JSON.stringify(m)} title={m.path}>
            <Glyph name={m.kind === "layer" ? m.name : "code"} size={12} />
            {m.kind === "layer"
              ? (m.label ?? m.name)
              : `${m.path.split("/").at(-1)} (${m.write ? "may change" : "read only"})`}
          </small>
        ))}
        <p>{text}</p>
      </div>
      {children}
    </div>
  );
}

/** A small picture that opens at its full size. */
function Picture({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="picture"
        data-nox-focus-ring=""
        aria-label={`Open ${label.toLowerCase()}`}
        onClick={() => setOpen(true)}
      >
        <img src={url} alt={label} />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        className="picture-dialog"
        aria-label={label}
      >
        <button type="button" aria-label="Close" onClick={() => setOpen(false)}>
          <img src={url} alt={label} />
        </button>
      </Dialog>
    </>
  );
}

const endings: Partial<Record<NonNullable<ChatTurn["outcome"]>, string>> = {
  cancelled: "Stopped. Nothing was changed.",
  stopped: "Stopped before you answered. What was done so far is in the draft.",
  interrupted: "Studio restarted during this request. Its draft was discarded.",
};
function Turn({
  chat,
  turn,
  saved,
  latest,
  canRetry,
  children,
}: {
  /** The ID of the conversation. */
  chat: string;
  turn: ChatTurn;
  /** What it did is in the file, so asking again would do it twice. */
  saved: boolean;
  latest: boolean;
  canRetry: boolean;
  children?: React.ReactNode;
}) {
  const { parts, prompt, selection, status, outcome, usage, thought } = turn;
  // A provider that is stopped does not tell what it used, but the time is known.
  const spent = [
    usage && `${count(usage.input + usage.output)} tokens`,
    usage && costOf(usage),
    tookText(turn),
  ].filter(Boolean);
  const running = status !== "done";
  const busy = parts.some((p) => p.type === "tool" && p.state === "running");
  const ending = outcome && endings[outcome];
  return (
    <article className="turn">
      <Request
        text={prompt}
        selection={selection}
        mentions={turn.mentions}
        pictures={turn.images.map((name) => pictureUrl(chat, name))}
      >
        {latest && canRetry && !saved && (
          <div className="request-tools">
            <Button
              type="button"
              className="icon-button"
              aria-label="Change this message"
              title="Change this message. What it did is taken back."
              onClick={() => editTurn(turn)}
            >
              <Glyph name="pencil" size={13} />
            </Button>
            <Button
              type="button"
              className="icon-button"
              aria-label="Send this message again"
              title="Send this message again. What it did is taken back."
              onClick={() => retryTurn(turn)}
            >
              <Glyph name="repeat" size={13} />
            </Button>
          </div>
        )}
      </Request>
      {groups(tellingParts(parts)).map((group, index) =>
        Array.isArray(group) ? (
          <Lookups key={index} parts={group} chat={chat} />
        ) : group.type === "text" ? (
          <Markdown key={index} text={group.text} />
        ) : group.type === "thought" ? (
          <Thought key={index} text={group.text} />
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
                  onClick={() => retryTurn(turn)}
                >
                  Try again
                </Button>
              )}
            </div>
          </div>
        ),
      )}
      {status === "stopping" && (
        <p className="card-line" role="status">
          <ActivityDots className="working-dots" />
          Stopping…
        </p>
      )}
      {running && status !== "stopping" && !busy && !isHandedIn(turn) && (
        <p className="card-line" role="status">
          <ActivityDots className="working-dots" />
          {thought.trim() ? (
            <span className="thought" role="presentation" aria-hidden="true">
              {latestThought(thought)}
            </span>
          ) : status === "waiting" ? (
            "Starting…"
          ) : (
            "Thinking…"
          )}
        </p>
      )}
      {(!children || outcome === "stopped") && ending && (
        <p className="card-line">{ending}</p>
      )}
      {children}
      {status === "done" && spent.length > 0 && (
        <p className="usage" title={usage ? usageTitle(usage) : undefined}>
          {spent.join(" · ")}
        </p>
      )}
    </article>
  );
}

const count = (tokens: number) =>
  tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(1)}k`;
const usageTitle = ({ input, output }: Usage) =>
  `${input.toLocaleString("en")} tokens read and ${output.toLocaleString("en")} written, as the provider counts them`;

const alone = new Set(["studio_edit", "studio_request_scope"]);
/** Edits stand on their own. Reading and checking between them is one line. */
function groups(parts: ChatPart[]) {
  const result: (ChatPart | ToolPart[])[] = [];
  const asked = new Map(
    parts.flatMap((p) =>
      p.type === "tool" && p.name === "studio_request_scope"
        ? [[p.title, p]]
        : [],
    ),
  );
  for (const part of parts) {
    // An agent elsewhere asks again until there is an answer. That is one question.
    if (
      part.type === "tool" &&
      part.name === "studio_request_scope" &&
      asked.get(part.title) !== part
    )
      continue;
    const last = result.at(-1);
    if (part.type !== "tool" || alone.has(part.name)) result.push(part);
    else if (Array.isArray(last)) last.push(part);
    else result.push([part]);
  }
  return result;
}

/** What the agent thought before a step, as one line. All of it is a click away. */
function Thought({ text }: { text: string }) {
  const { first } = firstSentence(text);
  return (
    <Row
      state="done"
      glyph="agent"
      title={
        <span className="thought">
          <Inline text={first} />
        </span>
      }
    >
      <Markdown text={text} />
    </Row>
  );
}

function Row({
  state,
  glyph = "check",
  title,
  open: initial,
  aside,
  children,
}: {
  state: ToolPart["state"];
  /** Of a step that is done. */
  glyph?: string;
  title: React.ReactNode;
  open?: boolean;
  /** Stays in sight next to a long title. */
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [chosen, setChosen] = useState<boolean>();
  const open = !!children && (chosen ?? !!initial);
  const Head = children ? "button" : "div";
  return (
    <div className="tool" data-state={state}>
      <Head
        className="tool-head"
        {...(children && {
          type: "button",
          "data-nox-focus-ring": "",
          "aria-expanded": open,
          onClick: () => setChosen(!open),
        })}
      >
        {state === "running" ? (
          <ActivityDots className="working-dots" />
        ) : (
          <Glyph
            name={
              state === "failed"
                ? "alert"
                : state === "stopped"
                  ? "stop"
                  : glyph
            }
            size={14}
          />
        )}
        <span>{title}</span>
        {aside}
        {children && <Glyph name="chevron" size={12} />}
      </Head>
      {open && <div className="tool-detail">{children}</div>}
    </div>
  );
}

/** Selects the layers that steps were about, if they still are on the canvas. */
function StepLink({
  places,
  steps,
  children,
}: {
  places: Places | undefined;
  /** By their places in the edit. */
  steps: number[];
  children: React.ReactNode;
}) {
  const nodes = steps.flatMap((index) => places?.nodes[index] ?? []);
  const file = useStudio((s) => s.model.file);
  // One that goes away under the pointer says no goodbye.
  const pointed = useRef(false);
  useEffect(() => () => void (pointed.current && hover("")), []);
  if (!nodes.length || places!.path !== file) return children;
  const found = () =>
    idsNow(nodes, places!.revision).filter((id) => layerById(getState(), id));
  const point = (on: boolean) => {
    pointed.current = on;
    hover((on && found()[0]) || "");
  };
  return (
    <button
      type="button"
      className="step-link"
      data-nox-focus-ring=""
      title="Select it on the canvas"
      onPointerEnter={() => point(true)}
      onPointerLeave={() => point(false)}
      onFocus={() => point(true)}
      onBlur={() => point(false)}
      onClick={() => {
        const ids = found();
        if (!ids.length) return notify("This element is not there any more.");
        selectAll(ids);
        reveal(ids.at(-1)!);
      }}
    >
      {children}
    </button>
  );
}

/** A request for more permissions, with what became of it. The reason is one click away. */
function Question({ part }: { part: ToolPart }) {
  const { state, title, asks, at, detail, steps = [] } = part;
  const waits = state === "running" && !!asks;
  const text = waits
    ? `Waiting for you to allow ${asks}`
    : asks && detail && state === "done"
      ? // “You allowed it”, or not.
        detail.replace(/ it$/, "") + ` ${asks}`
      : [title.replace(/\.$/, ""), detail].filter(Boolean).join(". ");
  return (
    <Row
      state={state}
      glyph="lock"
      title={text}
      aside={waits && <Elapsed since={at} />}
    >
      {steps.length > 0 && <p className="tool-reason">{steps.join(" ")}</p>}
    </Row>
  );
}

function Edit({ part, open }: { part: ToolPart; open: boolean }) {
  const { places } = part;
  const { state, title, steps = [], detail, told } = part;
  const lines =
    part.groups ?? steps.map((text, index) => ({ text, steps: [index] }));
  const several = lines.length > 1;
  if (part.name === "studio_request_scope") return <Question part={part} />;
  return (
    <Row
      state={state}
      open={open}
      title={
        several ? (
          title
        ) : (
          <StepLink
            places={detail ? undefined : places}
            steps={lines[0]?.steps ?? []}
          >
            <Inline text={lines[0]?.text ?? title} />
          </StepLink>
        )
      }
    >
      {several || detail ? (
        <>
          {detail && <p className="tool-problem">{detail}</p>}
          {several && (
            <ul>
              {lines.map(({ text, steps }, index) => (
                <li key={index}>
                  <StepLink places={places} steps={steps}>
                    <Inline text={text} />
                  </StepLink>
                </li>
              ))}
            </ul>
          )}
          {told && <Told text={told} />}
        </>
      ) : undefined}
    </Row>
  );
}

/** What the agent was told, for somebody who wants to know more. */
const Told = ({ text }: { text: string }) => (
  <details className="tool-told">
    <summary>What the assistant was told</summary>
    <p>{text}</p>
  </details>
);

function Lookups({ parts, chat }: { parts: ToolPart[]; chat: string }) {
  const running = parts.find((p) => p.state === "running");
  const ended =
    (["failed", "stopped"] as const).find((state) =>
      parts.some((p) => p.state === state),
    ) ?? "done";
  const line = (p: ToolPart) =>
    p.detail ? `${p.title}. ${p.detail}` : p.title;
  const pictures = parts.flatMap((p) =>
    p.image ? [{ url: pictureUrl(chat, p.image), label: p.title }] : [],
  );
  const shots = pictures.length > 0 && (
    <div className="pictures">
      {pictures.map((picture) => (
        <Picture key={picture.url} {...picture} />
      ))}
    </div>
  );
  if (parts.length === 1)
    return (
      <>
        <Row state={parts[0].state} title={line(parts[0])}>
          {parts[0].told && <Told text={parts[0].told} />}
        </Row>
        {shots}
      </>
    );
  return (
    <>
      <Row
        state={running ? "running" : ended}
        title={running?.title ?? `Looked around in ${parts.length} steps`}
      >
        <ul>
          {parts.map((part) => (
            <li key={part.call} data-state={part.state}>
              {line(part)}
              {part.told && <Told text={part.told} />}
            </li>
          ))}
        </ul>
      </Row>
      {shots}
    </>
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
          <Request text={task.request ?? task.summary} />
          {task.followUps.map((text, index) => (
            <Request key={index} text={text} />
          ))}
          {task.asked && task.state === "submitted" && (
            <p className="card-line" role="status">
              {label} has not gone on with this yet
            </p>
          )}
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
