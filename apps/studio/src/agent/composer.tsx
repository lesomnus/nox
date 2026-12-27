import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, ToggleButton } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import {
  cancelChat,
  openTask,
  type Chat,
  type ChatTurn,
  type Mention,
} from "../client";
import { useChat } from "../client/react";
import { Glyph } from "../icons";
import {
  getSession,
  layerById,
  nameOf,
  nameOfLayer,
  useStudio,
} from "../state/store";
import { useDisconnected } from "../toolbar/connection";
import { MentionMenu, mentionAt, useMentions, wordOf } from "./mentions";
import { Elapsed, useRecall } from "./progress";
import { readPictures } from "./pictures";
import {
  addMention,
  allowsNothing,
  composerId,
  dropSelection,
  getAssistant,
  sendDraft,
  setDraft,
  setMentions,
  setPictures,
  setScope,
  stopEditing,
  unqueue,
  useAssistant,
  useComponent,
  workElsewhere,
} from "./state";
import { stopTitle, useServer } from "./task-card";

/** The request with what it is about and what the agent may change. */
export function Composer({
  running = false,
  goesOn = false,
  byHand = 0,
  onStop,
  asks = false,
  turn,
  disabled,
  label,
  away,
}: {
  running?: boolean;
  /** The next message continues an open task, which keeps its scope. */
  goesOn?: boolean;
  /** How many edits of this person the open draft has. */
  byHand?: number;
  onStop?: () => Promise<unknown>;
  /** The agent waits for a permission. */
  asks?: boolean;
  /** The message that the agent works on. */
  turn?: ChatTurn;
  /** Why nothing can be sent. */
  disabled?: string;
  label: string;
  /** The other files that the agent is busy with, so that a message begins a new request. */
  away?: string;
}) {
  const file = useStudio((s) => nameOf(s.model.file));
  const draft = useAssistant((s) => s.draft);
  const sending = useAssistant((s) => s.sending);
  const problem = useAssistant((s) => s.problem);
  const editing = useAssistant((s) => s.editing);
  const pictures = useAssistant((s) => s.pictures);
  const nothing = useAssistant((s) => allowsNothing(s.scope));
  const external = useAssistant((s) => !!s.external);
  const offline = useDisconnected();
  const [cursor, setCursor] = useState(0);
  const [refused, setRefused] = useState<string>();
  /** The text that somebody wanted to send while that was not possible. */
  const [held, setHeld] = useState<string>();
  const [over, setOver] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const id = useId();

  const recall = useRecall(draft, setDraft);
  const chosen = useAssistant((s) => s.mentions);
  const found = mentionAt(draft, cursor, chosen.map(wordOf));
  const choose: Parameters<typeof useMentions>[1] = ({
    word: name,
    mention,
  }) => {
    if (!found) return;
    const word = `@${name} `;
    const at = found.start + word.length;
    // The next key can come before the next frame, and has to find the cursor in its place.
    flushSync(() => {
      setDraft(draft.slice(0, found.start) + word + draft.slice(cursor));
      setCursor(at);
      addMention(mention);
    });
    field.current?.setSelectionRange(at, at);
  };
  const mentions = useMentions(found, choose);
  const attach = async (files: Iterable<File>) => {
    const before = getAssistant().pictures;
    const { pictures, problem } = await readPictures(files, before.length);
    setRefused(problem);
    if (pictures.length)
      setPictures([...getAssistant().pictures, ...pictures].slice(0, 4));
  };

  const blocked = offline
    ? "Studio is disconnected."
    : (disabled ??
      (nothing && !goesOn && !running
        ? "Allow at least one change."
        : // The other agent has no conversation here in which a message could wait.
          external && sending
          ? "Your last request is still being handed over. Send this one in a moment."
          : undefined));
  const written = !!draft.trim();
  const send = () => {
    if (!written) return;
    if (blocked) return setHeld(draft);
    void sendDraft();
  };
  const problems = problem ?? refused ?? (held === draft ? blocked : undefined);
  return (
    <form
      className="composer"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {problems && (
        <p className="card-problem" role="alert">
          {problems}
        </p>
      )}
      <Queue />
      <div
        className="composer-box"
        data-over={over || undefined}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(false);
          void attach(e.dataTransfer.files);
        }}
      >
        {editing !== undefined && (
          <p className="composer-editing">
            <span>
              Changing your last message
              {byHand > 0 && ". Sending it discards your edits of the draft"}
            </span>
            <Button type="button" onClick={stopEditing}>
              Cancel
            </Button>
          </p>
        )}
        {away && (
          <p className="composer-editing">
            <span>
              {running ? "The agent works on" : "There is a draft in"} {away}.
              This is a new request for {file}.
            </span>
          </p>
        )}
        <Context fixed={!away && (goesOn || running)} />
        {pictures.length > 0 && (
          <ul className="composer-pictures" aria-label="Attached pictures">
            {pictures.map(({ url }, index) => (
              <li key={index}>
                <img src={url} alt={`Picture ${index + 1}`} />
                <button
                  type="button"
                  data-nox-focus-ring=""
                  aria-label={`Remove picture ${index + 1}`}
                  onClick={() =>
                    setPictures(pictures.filter((_, i) => i !== index))
                  }
                >
                  <CloseIcon size={10} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <MentionMenu id={id} list={mentions} choose={choose} />
        <textarea
          ref={field}
          id={composerId}
          aria-label="Request"
          aria-autocomplete="list"
          aria-controls={mentions.options.length ? id : undefined}
          aria-activedescendant={
            mentions.options.length ? `${id}-${mentions.active}` : undefined
          }
          rows={2}
          placeholder={
            running && !away
              ? "Say what comes next…"
              : goesOn
                ? "Ask for more changes…"
                : "What should change? @ names a layer or a file"
          }
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setCursor(e.target.selectionStart);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
          onBlur={mentions.close}
          onPaste={(e) => {
            const { files } = e.clipboardData;
            if (!files.length) return;
            e.preventDefault();
            void attach(files);
          }}
          onKeyDown={(e) => {
            // Enter also ends the composition of a Korean or Japanese word.
            if (e.nativeEvent.isComposing) return;
            if (mentions.onKey(e.key)) return e.preventDefault();
            if (recall(e.key)) return e.preventDefault();
            if (e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            send();
          }}
        />
        <footer>
          {running && !away ? (
            <small>
              {turn && <Elapsed since={turn.startedAt} />} · Your next message
              waits its turn.{" "}
              {asks
                ? "Stopping keeps the draft so far."
                : "Stopping discards the changes."}
            </small>
          ) : goesOn ? (
            <small>Goes on with the open request and its permissions.</small>
          ) : (
            <Scope />
          )}
          <input
            ref={upload}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Pictures to attach"
            onChange={(e) => {
              void attach([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            className="icon-button"
            aria-label="Attach a picture"
            title="Attach a picture. You can also paste or drop one."
            onClick={() => upload.current?.click()}
          >
            <Glyph name="Image" size={14} />
          </Button>
          {running && onStop && (
            <Button
              type="button"
              variant="solid"
              className="composer-stop"
              title={stopTitle(asks)}
              onClick={onStop}
            >
              <Glyph name="stop" size={12} />
              Stop
            </Button>
          )}
          {(!running || !!draft.trim()) && (
            <Button
              type="submit"
              variant="solid"
              className="composer-send primary"
              aria-label="Send"
              title={
                blocked ??
                (running || sending ? "Send when it is done" : "Send (Enter)")
              }
              disabled={!written || !!blocked}
              // What is written meanwhile waits its turn.
              loading={sending && !written}
            >
              <Glyph name="send" size={14} />
            </Button>
          )}
        </footer>
      </div>
    </form>
  );
}

export function ChatComposer({ chat }: { chat: Chat }) {
  const state = useChat(chat);
  // Follows the task, which the chat reads from the server.
  useServer();
  const task = openTask(getSession().client, state);
  const running = state.running;
  useStudio((s) => s.model.file);
  const away = workElsewhere(chat);
  return (
    <Composer
      label="Continue the conversation"
      running={running}
      goesOn={!running && !away && task?.state === "submitted"}
      away={away?.paths.map(nameOf).join(", ")}
      byHand={task?.byHand.done.length}
      onStop={() => cancelChat(chat)}
      asks={!!task?.expansion}
      turn={running ? state.turns.at(-1) : undefined}
    />
  );
}

/** Messages that were written while the agent worked. */
function Queue() {
  const queue = useAssistant((s) => s.queue);
  const file = useStudio((s) => s.model.file);
  if (!queue.length) return null;
  return (
    <ul className="queue" aria-label="Waiting messages">
      {queue.map(({ id, prompt, on }) => (
        <li key={id}>
          <span title={prompt}>{prompt}</span>
          <small>
            {on.path === file ? "Next" : `Next · ${nameOf(on.path)}`}
          </small>
          <button
            type="button"
            data-nox-focus-ring=""
            aria-label={`Do not send “${prompt}”`}
            onClick={() => unqueue(id)}
          >
            <CloseIcon size={10} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Chip({
  icon,
  name,
  detail,
  children,
  onRemove,
  tone,
}: {
  icon: string;
  name: string;
  detail?: string;
  tone?: "file";
  children?: React.ReactNode;
  onRemove: () => void;
}) {
  return (
    <div className="context" data-tone={tone}>
      <Glyph name={icon} size={12} />
      <b>{name}</b>
      {detail && <span>{detail}</span>}
      {children}
      <button
        type="button"
        data-nox-focus-ring=""
        aria-label={`Remove ${name} from the request`}
        onClick={onRemove}
      >
        <CloseIcon size={10} />
      </button>
    </div>
  );
}

/** What “this” means in the request, and what was named with `@`. */
function Context({ fixed }: { fixed: boolean }) {
  const state = useStudio((s) => s);
  const dropped = useAssistant((s) => s.dropped);
  const mentions = useAssistant((s) => s.mentions);
  const file = nameOf(state.model.file);
  const layers = state.selection.flatMap((id) => {
    const layer = dropped.includes(id) ? undefined : layerById(state, id);
    return layer ? [layer] : [];
  });
  if (!layers.length && !mentions.length) return null;
  const remove = (gone: Mention) =>
    setMentions(mentions.filter((m) => m !== gone));
  return (
    <div className="contexts" role="group" aria-label="About">
      {layers.map((layer) => (
        <Chip
          key={layer.id}
          icon={layer.name}
          name={nameOfLayer(layer)}
          detail={
            layers.length > 1 ? `:${layer.line}` : `${file}:${layer.line}`
          }
          onRemove={() => dropSelection(layer.id)}
        />
      ))}
      {mentions.map((m) =>
        m.kind === "layer" ? (
          <Chip
            key={m.path + m.node}
            icon={m.name}
            name={m.label ?? m.name}
            detail={m.label && m.name}
            onRemove={() => remove(m)}
          />
        ) : (
          <Chip
            key={m.path}
            icon="code"
            tone="file"
            name={nameOf(m.path)}
            onRemove={() => remove(m)}
          >
            {!fixed && (
              <button
                type="button"
                className="access"
                data-nox-focus-ring=""
                aria-pressed={m.write}
                title={
                  m.write
                    ? `The agent may change ${m.path}. Click to let it only read.`
                    : `The agent may read ${m.path}. Click to let it change the file.`
                }
                aria-label={`The agent may change ${nameOf(m.path)}`}
                onClick={() =>
                  setMentions(
                    mentions.map((o) =>
                      o === m ? { ...m, write: !m.write } : o,
                    ),
                  )
                }
              >
                <i aria-hidden="true" />
                May change
              </button>
            )}
          </Chip>
        ),
      )}
    </div>
  );
}
/** What the agent may change, as switches in plain words. */
function Scope() {
  const scope = useAssistant((s) => s.scope);
  const component = useComponent();
  const file = useStudio((s) => nameOf(s.model.file));
  const inside = !!component && !scope.whole;
  const [open, setOpen] = useState(false);
  const id = useId();
  const modules = scope.imports.join(", ") || "nothing";
  const kinds = [
    {
      name: "layout" as const,
      short: "Layout and text",
      long: "Change layout and text",
    },
    {
      name: "markup" as const,
      short: "Custom elements",
      long: "Write custom elements that the properties panel cannot make",
    },
    {
      name: "behavior" as const,
      short: "Behavior",
      long: "Add interactive behavior, such as state and what a click does",
    },
  ];
  return (
    <div className="scope" role="group" aria-label="The agent may change">
      <Button
        type="button"
        className="chip"
        aria-label={
          inside
            ? `Only ${component}. Allow the whole file`
            : component
              ? `Whole file. Limit to ${component}`
              : `Whole file ${file}`
        }
        title={
          inside
            ? `Only ${component} may change. Click to allow the whole file.`
            : component
              ? `All of ${file} may change. Click to allow only ${component}.`
              : `All of ${file} may change. Select an element to limit this.`
        }
        disabled={!component}
        onClick={() => setScope({ whole: !scope.whole })}
      >
        <Glyph name={inside ? "Box" : "frame"} size={12} />
        <span>{inside ? component : file}</span>
      </Button>
      {kinds.map(({ name, short, long }) => (
        <ToggleButton
          key={name}
          className="chip"
          pressed={scope[name]}
          aria-label={long}
          title={long}
          onPressedChange={(on) => setScope({ [name]: on })}
        >
          <Glyph name={scope[name] ? "check" : "add"} size={12} />
          <span>{short}</span>
        </ToggleButton>
      ))}
      <Button
        type="button"
        className="chip"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Add imports from: ${modules}`}
        title={`Add imports from: ${modules}`}
        onClick={() => setOpen(!open)}
      >
        <Glyph name={scope.imports.length ? "check" : "add"} size={12} />
        <span>Imports</span>
        <Glyph name="chevron" size={10} />
      </Button>
      {open && <Imports id={id} />}
    </div>
  );
}

/** The modules whose imports may change, to add and remove. */
function Imports({ id }: { id: string }) {
  const imports = useAssistant((s) => s.scope.imports);
  const [name, setName] = useState("");
  const add = () => {
    const module = name.trim();
    if (module && !imports.includes(module))
      setScope({ imports: [...imports, module] });
    setName("");
  };
  return (
    <div id={id} className="imports" role="group" aria-label="Allowed imports">
      <span>Add imports from</span>
      {imports.map((module) => (
        <span key={module} className="module">
          <code>{module}</code>
          <button
            type="button"
            data-nox-focus-ring=""
            aria-label={`Remove ${module}`}
            onClick={() =>
              setScope({ imports: imports.filter((m) => m !== module) })
            }
          >
            <CloseIcon size={10} />
          </button>
        </span>
      ))}
      <input
        aria-label="Module to allow"
        placeholder="Add a module"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          add();
        }}
        onBlur={add}
      />
    </div>
  );
}
