import { useEffect } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { useIssues, useProblems } from "../state/issues";
import { panelsIn } from "../panels/registry";
import { mod } from "../state/actions";
import { People } from "./people";
import { useApp } from "../state/app";
import { shareSelection } from "../state/others";
import {
  dismiss,
  holderOf,
  isBusy,
  isReviewing,
  nameOf,
  setPanel,
  setState,
  undoAnyway,
  useStudio,
} from "../state/store";

/** Save state, messages about the file, and the panels docked at the bottom. */
export function StatusBar() {
  const file = useStudio((s) => nameOf(s.model.file));
  const notice = useStudio((s) => s.notice);
  const { reading } = useApp();
  const busy = useStudio(isBusy);
  const design = useStudio((s) => s.mode === "design");
  const passing = useStudio((s) => s.passing);
  const problems = useProblems();
  const issues = useIssues().length;
  const connected = useStudio((s) => s.edit.connected);
  const unsent = useStudio((s) => s.edit.unsent);
  const holder = useStudio((s) => {
    const holder = holderOf(s);
    if (holder?.task?.state === "submitted") return "submitted";
    return holder?.label;
  });
  const reviewing = useStudio(isReviewing);
  const deleted = useStudio((s) => s.edit.deleted);
  const shown = useStudio((s) => s.model.revision);
  const saved = useStudio((s) => s.edit.savedRevision);
  const behind = useStudio((s) => s.model.revision !== s.edit.revision);
  const dragging = useStudio((s) => !!s.drag);
  const { open, tab } = useStudio((s) => s.panels.bottom);
  useEffect(() => {
    if (notice?.tone !== "info") return;
    const timer = setTimeout(() => setState({ notice: undefined }), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(shareSelection, []);
  return (
    <footer className="studio-status">
      <div className="docked">
        {panelsIn("bottom").map(({ id, title, icon }) => {
          const shown = open && tab === id;
          return (
            <Button
              key={id}
              type="button"
              aria-pressed={shown}
              onClick={() => setPanel("bottom", { open: !shown, tab: id })}
            >
              {icon}
              {id === "issues" && issues === 1 ? "Issue" : title}
            </Button>
          );
        })}
      </div>
      <p role="status" data-tone={notice?.tone}>
        {notice?.tone === "info" && !problems.length
          ? notice.text
          : reading
            ? "Reading the project’s components…"
            : ""}
      </p>
      <People />
      <p
        className="save-state"
        data-busy={busy || !connected || !!holder}
        data-broken={problems.length > 0 || deleted}
        // The frame shows a new version a moment after it is saved.
        data-behind={behind || undefined}
        // Which version the canvas shows, and which one the edit server last told of. The tests
        // wait for them.
        data-shown={shown}
        data-saved={saved}
      >
        {!connected
          ? unsent
            ? `Reconnecting… ${unsent === 1 ? "1 change waits" : `${unsent} changes wait`}`
            : "Reconnecting to the edit server…"
          : deleted
            ? `${file} was deleted`
            : problems.length
              ? `${file} has ${problems.length === 1 ? "a problem" : `${problems.length} problems`}`
              : passing
                ? `Using the running app while you hold ${mod}+Alt`
                : !design
                  ? "Preview: using the running app"
                  : reviewing && dragging
                    ? "Release to change the draft, Esc to cancel"
                    : holder === "submitted"
                      ? "Shows changes that are not saved yet"
                      : holder
                        ? `${holder} is changing ${file}`
                        : dragging
                          ? "Release to save, Esc to cancel"
                          : busy
                            ? "Saving…"
                            : `Saved to ${file}`}
      </p>
    </footer>
  );
}

/** A rejected edit needs attention, so it stays until dismissed. */
export function ErrorNotice() {
  const notice = useStudio((s) => s.notice);
  const refused = useStudio((s) => s.edit.conflict ?? s.edit.error);
  const text =
    refused?.message ?? (notice?.tone === "error" ? notice.text : undefined);
  if (!text) return null;
  const { title } = notice ?? {};
  const travel = refused?.code.startsWith("history_");
  const anyway = refused?.anyway;
  return (
    <div className="error-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>
          {travel
            ? "Nothing was undone or redone"
            : (!refused && title) || "Your change was not saved"}
        </strong>
        <p>{text}</p>
        {anyway && (
          <Button type="button" onClick={() => void undoAnyway()}>
            {anyway.op === "undo" ? "Undo anyway" : "Redo anyway"}
          </Button>
        )}
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={dismiss}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
