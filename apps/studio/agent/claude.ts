import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Availability, Provider, Turn } from "./provider";

const SERVER = "nox-studio";
const PREFIX = `mcp__${SERVER}__`;
export const DEFAULT_MODEL = "claude-opus-5-6";

// What Claude Code needs to run, to reach the API and to sign in. The rest of the environment is
// none of its business.
const PASSED =
  /^(PATH|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|COMSPEC|PATHEXT|TMPDIR|TEMP|TMP|LANG|LC_ALL|SHELL|XDG_\w+|(HTTPS?|NO|ALL)_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_\w+|ANTHROPIC_\w+|CLAUDE_CONFIG_DIR|CLAUDE_CODE_(OAUTH_TOKEN|USE_\w+|SKIP_\w+_AUTH)|AWS_\w+|GOOGLE_\w+|CLOUD_ML_REGION|VERTEX_\w+|AZURE_\w+)$/i;
const KEYS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
];

/** A person can take their time to answer a request for permission. */
const PATIENCE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Claude Code tells the model the email address of the account it is logged in with, and has no
 * setting against it. So a login is only used if the person asks for that.
 */
const loginAllowed = () => process.env.NOX_STUDIO_CLAUDE_LOGIN === "1";
const hasKey = () => KEYS.some((name) => process.env[name]);

function environment(emptyConfig: string) {
  const passed = Object.entries(process.env).filter(([k]) => PASSED.test(k));
  return {
    ...Object.fromEntries(passed),
    // With a key, the account of a login that may be there as well stays unknown.
    ...(hasKey() && {
      CLAUDE_CONFIG_DIR: emptyConfig,
      CLAUDE_CODE_OAUTH_TOKEN: undefined,
    }),
    CLAUDE_AGENT_SDK_CLIENT_APP: "nox-studio",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    // A call that waits for the person is not stuck.
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0",
  };
}

/** Whether Claude Code seems to have a login. Never reads it. */
function loggedIn() {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return true;
  // It is in the keychain there.
  if (process.platform === "darwin") return true;
  const dir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  return existsSync(join(dir, ".credentials.json"));
}

/** Why Claude cannot be used, for the person. */
function missingAccess() {
  if (hasKey() || (loginAllowed() && loggedIn())) return null;
  if (loggedIn() && !loginAllowed())
    return "Set ANTHROPIC_API_KEY and restart Studio. Your Claude Code login works too, but Claude Code then tells the model your email address. Set NOX_STUDIO_CLAUDE_LOGIN=1 if that is fine.";
  return "No access to Claude was found. Set ANTHROPIC_API_KEY and restart Studio.";
}

/** Claude through the Agent SDK, with an API key or, if the person allows it, a login of Claude Code. */
export class Claude implements Provider {
  name = "claude" as const;
  label = "Claude";
  private model = process.env.NOX_STUDIO_MODEL || DEFAULT_MODEL;

  async status(): Promise<Availability> {
    const { model } = this;
    try {
      await import("@anthropic-ai/claude-agent-sdk");
    } catch {
      const reason =
        "The Claude Agent SDK is not installed. Add @anthropic-ai/claude-agent-sdk to the project.";
      return { model, available: false, reason };
    }
    const reason = missingAccess();
    return { model, available: !reason, reason };
  }

  async run(turn: Turn) {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const abort = new AbortController();
    const stop = () => abort.abort();
    turn.signal.addEventListener("abort", stop);
    if (turn.signal.aborted) stop();
    // Claude Code tells the model its directory, so it gets one that says nothing.
    const cwd = mkdtempSync(join(tmpdir(), "nox-studio-"));
    let complaint = "";
    try {
      const messages = query({
        prompt: turn.images.length ? withImages(turn) : turn.prompt,
        options: {
          model: this.model,
          systemPrompt: turn.system,
          ...thinking(this.model),
          // No shell, no files, no web. Only the server below.
          tools: [],
          mcpServers: {
            [SERVER]: { type: "stdio", ...turn.mcp, timeout: PATIENCE_MS },
          },
          strictMcpConfig: true,
          allowedTools: [PREFIX + "*"],
          permissionPrompts: "none",
          settingSources: [],
          persistSession: false,
          verbatimPrompts: true,
          includePartialMessages: true,
          maxTurns: 80,
          cwd,
          env: environment(join(cwd, "config")),
          abortController: abort,
          stderr: (text) => (complaint = (complaint + text).slice(-2000)),
        },
      });
      for await (const message of messages) {
        if (turn.signal.aborted) return;
        switch (message.type) {
          case "system":
            if (message.subtype !== "init") break;
            check(message);
            break;
          case "stream_event": {
            const { event } = message;
            if (
              event.type === "content_block_start" &&
              event.content_block.type === "text"
            )
              turn.text("");
            if (
              event.type === "content_block_start" &&
              event.content_block.type === "thinking"
            )
              turn.thought("\n");
            // Writing a long edit takes a while, in which the person should not see nothing.
            if (
              event.type === "content_block_start" &&
              event.content_block.type === "tool_use"
            )
              turn.tool(
                event.content_block.id,
                event.content_block.name.replace(PREFIX, ""),
                undefined,
              );
            if (event.type !== "content_block_delta") break;
            if (event.delta.type === "text_delta") turn.text(event.delta.text);
            if (event.delta.type === "thinking_delta")
              turn.thought(event.delta.thinking);
            break;
          }
          case "assistant":
            for (const block of message.message.content)
              if (block.type === "tool_use")
                turn.tool(
                  block.id,
                  block.name.replace(PREFIX, ""),
                  block.input,
                );
            break;
          case "user": {
            const { content } = message.message;
            if (typeof content === "string") break;
            for (const block of content)
              if (block.type === "tool_result") {
                const parts = Array.isArray(block.content)
                  ? block.content
                  : [{ type: "text" as const, text: block.content ?? "" }];
                const first = parts.find((p) => p.type === "text");
                const text = first && "text" in first ? first.text : "";
                const image = parts.find((p) => p.type === "image");
                const picture =
                  image?.type === "image" && image.source.type === "base64"
                    ? { type: image.source.media_type, data: image.source.data }
                    : undefined;
                turn.toolDone(
                  block.tool_use_id,
                  !!block.is_error,
                  text,
                  picture,
                );
              }
            break;
          }
          case "result": {
            const { usage, total_cost_usd: cost } = message;
            turn.usage({
              input:
                usage.input_tokens +
                (usage.cache_read_input_tokens ?? 0) +
                (usage.cache_creation_input_tokens ?? 0),
              output: usage.output_tokens,
              ...(cost > 0 && { cost, ...(!hasKey() && { plan: true }) }),
            });
            if (message.subtype !== "success")
              throw new Error(
                message.subtype === "error_max_turns"
                  ? "Claude stopped after too many steps."
                  : message.errors.join("\n") || "Claude could not finish.",
              );
            if (message.is_error) throw new Error(message.result);
          }
        }
      }
    } catch (e) {
      if (turn.signal.aborted) return;
      const { message } = e as Error;
      throw new Error(
        complaint && /exited with code/.test(message)
          ? `${message}: ${complaint.trim()}`
          : message,
      );
    } finally {
      abort.abort();
      turn.signal.removeEventListener("abort", stop);
      rmSync(cwd, { recursive: true, force: true });
    }
  }
}

/**
 * What the models of the fifth generation say between two tools comes as thinking, and without a
 * summary it is empty. Older ones keep the settings of Claude Code.
 */
const thinking = (model: string) =>
  /claude-[a-z]+-5(?!\d)/.test(model)
    ? {
        thinking: { type: "adaptive", display: "summarized" } as const,
        // An edit of one screen. The person waits next to it.
        effort: "medium" as const,
      }
    : {};

/** The request as one message with pictures in front of the text. */
async function* withImages({ images, prompt }: Turn) {
  yield {
    type: "user" as const,
    parent_tool_use_id: null,
    message: {
      role: "user" as const,
      content: [
        ...images.map(({ type, data }) => ({
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: type as "image/png",
            data,
          },
        })),
        { type: "text" as const, text: prompt },
      ],
    },
  };
}

/** Ends the turn if anything but the Studio tools is there, whatever the reason. */
function check(init: {
  tools: string[];
  mcp_servers: { name: string; status: string }[];
}) {
  const other = init.tools.filter((name) => !name.startsWith(PREFIX));
  if (other.length)
    throw new Error(
      `Claude Code offers tools that Studio did not allow: ${other.join(", ")}.`,
    );
  const server = init.mcp_servers.find((s) => s.name === SERVER);
  if (server?.status === "failed")
    throw new Error("The Studio tools did not start.");
}
