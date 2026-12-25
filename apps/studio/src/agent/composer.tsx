import { useId, useState } from "react";
import { Button, ToggleButton } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { cancelChat, openTask, type Chat } from "../client";
import { useChat } from "../client/react";
import { Glyph } from "../icons";
import { getSession, layerById, nameOf, useStudio } from "../state/store";
import {
  allowsNothing,
  composerId,
  dropSelection,
  send,
  setDraft,
  setScope,
  useAssistant,
} from "./state";
import { useServer } from "./task-card";

/** The request with what it is about and what the agent may change. */
export function Composer({
  running = false,
  goesOn = false,
  onStop,
  disabled,
  label,
}: {
  running?: boolean;
  /** The next message continues an open task, which keeps its scope. */
  goesOn?: boolean;
  onStop?: () => Promise<unknown>;
  /** Why nothing can be sent. */
  disabled?: string;
  label: string;
}) {
  const draft = useAssistant((s) => s.draft);
  const sending = useAssistant((s) => s.sending);
  const problem = useAssistant((s) => s.problem);
  const nothing = useAssistant((s) => allowsNothing(s.scope));
  const blocked =
    disabled ?? (nothing && !goesOn ? "Allow at least one change." : undefined);
  const ready = !!draft.trim() && !sending && !running && !blocked;
  return (
    <form
      className="composer"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void send(draft);
      }}
    >
      {problem && (
        <p className="card-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="composer-box">
        <Context />
        <textarea
          id={composerId}
          aria-label="Request"
          rows={2}
          placeholder={goesOn ? "Ask for more changes…" : "What should change?"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter also ends the composition of a Korean or Japanese word.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
              return;
            e.preventDefault();
            if (ready) void send(draft);
          }}
        />
        <footer>
          {running ? (
            <small>Stopping discards what this request did.</small>
          ) : goesOn ? (
            <small>Goes on with the open request and its permissions.</small>
          ) : (
            <Scope />
          )}
          {running && onStop ? (
            <Button
              type="button"
              variant="solid"
              className="composer-send"
              aria-label="Stop"
              title="Stop and discard this draft"
              onClick={onStop}
            >
              <Glyph name="stop" size={14} />
            </Button>
          ) : (
            <Button
              type="submit"
              variant="solid"
              className="composer-send primary"
              aria-label="Send"
              title={blocked ?? "Send (Enter)"}
              disabled={!ready}
              loading={sending}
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
  return (
    <Composer
      label="Continue the conversation"
      running={running}
      goesOn={!running && task?.state === "submitted"}
      onStop={() => cancelChat(chat)}
    />
  );
}

/** What “this” means in the request. */
function Context() {
  const layer = useStudio((s) => layerById(s, s.selected));
  const file = useStudio((s) => nameOf(s.model.file));
  const dropped = useAssistant((s) => s.dropped);
  if (!layer || dropped) return null;
  return (
    <div className="context">
      <Glyph name={layer.name} size={12} />
      <b>{layer.name}</b>
      <span>
        {file}:{layer.line}
      </span>
      <button
        type="button"
        data-nox-focus-ring=""
        aria-label={`Remove ${layer.name} from the request`}
        onClick={dropSelection}
      >
        <CloseIcon size={10} />
      </button>
    </div>
  );
}

/** What the agent may change, as switches in plain words. */
function Scope() {
  const scope = useAssistant((s) => s.scope);
  const component = useAssistant((s) => s.selection?.component);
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
