// A real edit server on a temporary workspace, for the tests of this directory.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StudioClient } from "../src/client/client";
import type {
  CaptureRequested,
  ExecutionPolicy,
  SessionKind,
} from "../src/client/protocol";
import { EditServer } from "../vite/edit-server";
import { whyNotBuilt } from "./built-server";

export const PROFILE = `import { Stack, Text } from "@lesomnus/nox";

export default function ProfileCard() {
  const name = "박린 🎨";
  return (
    <Stack gap={8} padding={24}>
      <Text>{name}</Text>
      <Text variant="muted">Designer</Text>
    </Stack>
  );
}

export function Footer() {
  return <Text>footer</Text>;
}
`;

/** A picture of one pixel. */
export const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Answers questions for pictures like the browser of the person, with `PIXEL`. */
export function pretendCanvas(client: StudioClient) {
  const asked: CaptureRequested[] = [];
  client.listen((message) => {
    if (message.type !== "event" || message.event !== "capture.requested")
      return;
    const { capture, width } = message.data;
    asked.push(message.data);
    const size = { width: 1, height: 1, frame: width ?? 480, cut: false };
    void client.call("capture.resolve", {
      capture,
      picture: { data: PIXEL, revision: "shown", ...size },
    });
  });
  return asked;
}

export class Workspace {
  readonly root = mkdtempSync(join(tmpdir(), "nox-agent-"));
  readonly stateDir = join(this.root, "state");
  server!: EditServer;
  private clients: StudioClient[] = [];

  static async start(files: Record<string, string>, policy?: ExecutionPolicy) {
    const problem = whyNotBuilt();
    if (problem) throw new Error(problem);
    const workspace = new Workspace();
    for (const [path, text] of Object.entries(files))
      workspace.write(path, text);
    workspace.server = await EditServer.start({
      root: workspace.root,
      stateDir: workspace.stateDir,
      executionPolicy: policy,
      log: { info: () => {}, error: () => {} },
    });
    return workspace;
  }

  read = (path: string) => readFileSync(join(this.root, path), "utf8");
  write = (path: string, text: string) =>
    writeFileSync(join(this.root, path), text);

  async client(kind: SessionKind = "human") {
    const client = new StudioClient({
      url: () => this.server.current?.url ?? "http://127.0.0.1:0",
      token: () => {
        const { token, agentToken } = this.server.current!;
        return kind === "ai" ? agentToken : token;
      },
      label: kind,
      kind,
    });
    this.clients.push(client);
    await client.connect();
    return client;
  }

  async stop() {
    for (const client of this.clients) await client.close({ end: true });
    await this.server?.stop();
    rmSync(this.root, { recursive: true, force: true });
  }
}
