import { useEffect, useState } from "react";
import { Button } from "@lesomnus/nox";
import { boot } from "../client/boot";
import { Glyph } from "../icons";
import { OfflineNotice, useDisconnected } from "./connection";
import { followName, newNameOf } from "../state/screens";
import { nameOf, setState, useStudio } from "../state/store";

type Answer = { status: "running" | "starting" | "stopped"; error?: string };
const ask = (method: "GET" | "POST"): Promise<Answer | undefined> =>
  fetch("/__nox/edit-server", { method })
    .then((response) => (response.ok ? response.json() : undefined))
    .catch(() => undefined);

/** Explains why nothing can be saved, and what to do: no file, or no edit server. */
export function LostNotice() {
  const connected = useStudio((s) => s.edit.connected);
  const deleted = useStudio((s) => s.edit.deleted);
  const file = useStudio((s) => nameOf(s.model.file));
  const lost = useDisconnected();
  const path = useStudio((s) => s.model.file);
  const [renamed, setRenamed] = useState<string>();
  useEffect(() => {
    setRenamed(undefined);
    if (!deleted) return;
    let active = true;
    void newNameOf(path).then((name) => active && setRenamed(name));
    return () => void (active = false);
  }, [deleted, path]);
  const [stopped, setStopped] = useState(false);
  const [problem, setProblem] = useState("");
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    setStopped(false);
    setProblem("");
    if (connected) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    // One question at a time. A server that just started is slow, and a browser sends only a few
    // requests at once, which are for the page that is about to load.
    const look = async () => {
      if (!boot?.leaves()) {
        const answer = await ask("GET");
        if (active) setStopped(answer?.status === "stopped");
      }
      if (active) timer = setTimeout(look, 1000);
    };
    // It usually comes back by itself, so do not alarm anybody right away.
    timer = setTimeout(look, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [connected]);
  if (lost && !stopped) return <OfflineNotice />;
  if (!connected && stopped)
    return (
      <div className="error-notice" role="alert">
        <Glyph name="alert" />
        <div>
          <strong>The edit server stopped</strong>
          <p>
            {problem ||
              "It ended twice in a short time. Nothing can be saved until it runs again."}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={starting}
            onClick={async () => {
              setStarting(true);
              const answer = await ask("POST");
              setStarting(false);
              setProblem(
                answer?.error ??
                  (answer ? "" : "Vite does not answer either. Restart it."),
              );
            }}
          >
            {starting ? "Starting…" : "Start it again"}
          </Button>
        </div>
      </div>
    );
  if (connected && deleted)
    return (
      <div className="problem-notice" role="alert">
        <Glyph name="alert" />
        <div>
          <strong>
            {file} was {renamed ? `renamed to ${nameOf(renamed)}` : "deleted"}
          </strong>
          <p>
            The canvas shows its last version. Editing continues when the file
            is back.
          </p>
          {renamed && (
            <Button
              type="button"
              onClick={() => void followName(path, renamed)}
            >
              Open {nameOf(renamed)}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => setState({ dialog: "open" })}
          >
            Open another file
          </Button>
        </div>
      </div>
    );
  return null;
}
