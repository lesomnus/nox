import { useEffect, useState } from "react";
import {
  Button,
  CopyButton,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import type { SetupAnswer } from "../client/around";
import { askSetup, useAround } from "../state/around";
import { setState, useStudio } from "../state/store";
import "./new-screen.css";

/** Shows the setup of the screens before Studio writes it. */
export function SetupDialog() {
  const open = useStudio((s) => s.dialog === "setup");
  const around = useAround();
  const [answer, setAnswer] = useState<SetupAnswer>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setAnswer(undefined);
    setRefused(undefined);
    askSetup().then(
      (next) => active && setAnswer(next),
      (e: Error) => active && setRefused(e.message),
    );
    return () => void (active = false);
  }, [open]);
  const close = () => setState({ dialog: undefined });
  async function create() {
    setBusy(true);
    setRefused(undefined);
    try {
      const next = await askSetup(true);
      setAnswer(next);
      if (next.done) close();
    } catch (e) {
      setRefused((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const { why, file: config, code: line } = answer?.config ?? {};
  return (
    <Dialog open={open} onClose={close} className="new-screen setup-dialog">
      <DialogHeader>
        <DialogTitle>Create a setup file</DialogTitle>
      </DialogHeader>
      <DialogBody>
        {answer && (
          <>
            <p>
              {why
                ? `${answer.file} is there. Studio does not edit ${config}, because ${why}. It uses the setup as soon as you write this into it:`
                : answer.kept
                  ? `${answer.file} exists already and stays as it is:`
                  : `Studio writes ${answer.file}, which runs around every screen in Studio and never in the app:`}
            </p>
            {!why && (
              <pre aria-label={answer.file} tabIndex={0}>
                <code>{answer.code}</code>
              </pre>
            )}
            {!why && <p>And this into {config}:</p>}
            <pre aria-label={config} tabIndex={0}>
              <code>{line}</code>
            </pre>
            {!!around?.wrappers.length && !why && !answer.kept && (
              <p>
                Studio does not guess what {around.wrappers.join(", ")} need
                {around.wrappers.length > 1 ? "" : "s"}. The file has a place
                for {around.wrappers.length > 1 ? "them" : "it"}.
              </p>
            )}
          </>
        )}
      </DialogBody>
      {refused && (
        <p role="alert" className="new-screen-problem">
          {refused}
        </p>
      )}
      <DialogFooter>
        {why && line && <CopyButton value={line} variant="outline" />}
        <Button type="button" variant="outline" onClick={close}>
          {why ? "Close" : "Cancel"}
        </Button>
        {!why && (
          <Button
            type="button"
            variant="solid"
            disabled={busy || !answer}
            onClick={() => void create()}
          >
            {answer?.kept ? "Use this file" : "Create the file"}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
}
