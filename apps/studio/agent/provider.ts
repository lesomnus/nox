import type { Usage } from "../src/client/chat";
import type { Picture } from "./pictures";

/** What a provider needs for one turn of a chat. */
export type Turn = {
  /** The request, with the conversation so far. */
  prompt: string;
  /** Only the last message of the person. */
  message: string;
  /** Attached to the last message, as files in base64. */
  images: Picture[];
  system: string;
  /** Starts the MCP adapter in the AI session of the chat. Contains no secret. */
  mcp: { command: string; args: string[]; env: Record<string, string> };
  signal: AbortSignal;
  text(delta: string): void;
  /** What the agent thinks or is about to do, as a summary. It is shown while it is the newest. */
  thought(delta: string): void;
  /**
   * A call of a tool. A model takes a while to write a long one, so this can come twice: first
   * without an `input`, and once more when the input is complete.
   */
  tool(call: string, name: string, input: unknown): void;
  /** `result` is the text of the answer, and `picture` what came with it. */
  toolDone(
    call: string,
    failed: boolean,
    result: string,
    picture?: Picture,
  ): void;
  /** What the turn took, if the provider knows. */
  usage(usage: Usage): void;
};

export type Availability = {
  model: string | null;
  available: boolean;
  reason: string | null;
};

/** Drives a model, or something that acts like one, with the Studio tools and no others. */
export interface Provider {
  name: "claude" | "codex" | "scripted";
  label: string;
  status(): Promise<Availability>;
  /** Ends when the agent has nothing more to do. Rejects if it failed. */
  run(turn: Turn): Promise<void>;
}
