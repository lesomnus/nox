/** What a provider needs for one turn of a chat. */
export type Turn = {
  /** The request, with the conversation so far. */
  prompt: string;
  /** Only the last message of the person. */
  message: string;
  system: string;
  /** Starts the MCP adapter in the AI session of the chat. Contains no secret. */
  mcp: { command: string; args: string[]; env: Record<string, string> };
  signal: AbortSignal;
  text(delta: string): void;
  tool(call: string, name: string, input: unknown): void;
  toolDone(call: string, failed: boolean, result: string): void;
};

export type Availability = {
  model: string | null;
  available: boolean;
  reason: string | null;
};

/** Drives a model, or something that acts like one, with the Studio tools and no others. */
export interface Provider {
  name: "claude" | "scripted";
  label: string;
  status(): Promise<Availability>;
  /** Ends when the agent has nothing more to do. Rejects if it failed. */
  run(turn: Turn): Promise<void>;
}
