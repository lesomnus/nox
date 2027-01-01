import { Button, CopyButton, ScrollArea } from "@lesomnus/nox";
import type { AgentStatus } from "../client";
import { Glyph } from "../icons";

const command = (variable: string) => `${variable} npm run dev:studio`;
type Way = { title: string; code: string; copy: string; text: string };
const claude: Way[] = [
  {
    title: "With an API key",
    code: "ANTHROPIC_API_KEY",
    copy: command("ANTHROPIC_API_KEY=…"),
    text: "The usual way. Requests go to Claude with your key.",
  },
  {
    title: "With your Claude Code login",
    code: "NOX_STUDIO_CLAUDE_LOGIN=1",
    copy: command("NOX_STUDIO_CLAUDE_LOGIN=1"),
    text: "This tells the model the email address of your account, because Claude Code adds it to every request.",
  },
];
const codex: Way[] = [
  {
    title: "With Codex and an OpenAI API key",
    code: "NOX_STUDIO_AGENT=codex",
    copy: command("NOX_STUDIO_AGENT=codex OPENAI_API_KEY=…"),
    text: "Requests go to OpenAI with the key in OPENAI_API_KEY. This needs the codex program.",
  },
  {
    title: "With your Codex login",
    code: "NOX_STUDIO_CODEX_LOGIN=1",
    copy: command("NOX_STUDIO_AGENT=codex NOX_STUDIO_CODEX_LOGIN=1"),
    text: "It is not known whether Codex then tells the model about your account. Your own AGENTS.md of Codex goes along.",
  },
];
const demo: Way[] = [
  {
    title: "As a demo, without a model",
    code: "NOX_STUDIO_AGENT=scripted",
    copy: command("NOX_STUDIO_AGENT=scripted"),
    text: "A script answers a few fixed requests. Nothing leaves this machine.",
  },
];

/** Explains how to get an agent when the chat has none. */
export function Setup({ status }: { status: AgentStatus }) {
  // The one that was asked for comes first.
  const ways =
    status.provider === "codex"
      ? [...codex, ...claude, ...demo]
      : [...claude, ...codex, ...demo];
  return (
    <ScrollArea scrollbarLabel="Scroll setup" className="setup">
      <h3>Connect an assistant</h3>
      <p>
        Studio works without one. To ask for changes in your own words, start it
        with one of these.
      </p>
      {status.reason && <p className="setup-reason">{status.reason}</p>}
      <dl>
        {ways.map(({ title, code, copy, text }) => (
          <div key={code}>
            <dt>{title}</dt>
            <dd>
              <div className="setup-code">
                <code>{code}</code>
                <CopyButton value={copy} label="Copy the start command" />
              </div>
              <p>{text}</p>
            </dd>
          </div>
        ))}
      </dl>
      <External status={status} open />
    </ScrollArea>
  );
}

/** How to connect an agent the person already runs. */
export function External({
  status,
  open = false,
  onClose,
}: {
  status: AgentStatus;
  open?: boolean;
  onClose?: () => void;
}) {
  const { config, command } = status.external;
  if (!config) return null;
  return (
    <section
      className="setup-external"
      aria-label="Use an external agent"
      data-open={open}
    >
      <h3>
        Use an external agent
        {onClose && (
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        )}
      </h3>
      <p>
        Any agent that speaks MCP can work here. It appears in this panel when
        it connects, and gets a file only when you hand it a request.
      </p>
      <h4>Claude Code</h4>
      <div className="setup-code">
        <code>{command}</code>
        <CopyButton value={command} label="Copy the command" />
      </div>
      <h4>Other agents</h4>
      <div className="setup-code" data-block="">
        <pre tabIndex={0} aria-label="MCP configuration">
          {config}
        </pre>
        <CopyButton value={config} label="Copy the MCP configuration" />
      </div>
      <p className="setup-note">
        <Glyph name="alert" size={14} />
        An agent with its own file or shell tools can also write files directly.
        Studio notices such a change but cannot prevent it.
      </p>
    </section>
  );
}
