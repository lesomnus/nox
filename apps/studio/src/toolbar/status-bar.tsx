import { useEffect } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { panelsIn } from "../panels/registry";
import { isBusy, setPanel, setState, useStudio } from "../state/store";

/** Save state, messages about the file, and the panels docked at the bottom. */
export function StatusBar() {
  const file = useStudio((s) => s.model.file);
  const notice = useStudio((s) => s.notice);
  const busy = useStudio(isBusy);
  const design = useStudio((s) => s.mode === "design");
  const { open, tab } = useStudio((s) => s.panels.bottom);
  useEffect(() => {
    if (notice?.tone !== "info") return;
    const timer = setTimeout(() => setState({ notice: undefined }), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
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
              {title}
            </Button>
          );
        })}
      </div>
      <p role="status" data-tone={notice?.tone}>
        {notice?.tone === "info" ? notice.text : ""}
      </p>
      <p className="save-state" data-busy={busy}>
        {!design
          ? "Preview: using the running app"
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
  if (notice?.tone !== "error") return null;
  return (
    <div className="error-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>Your change was not saved</strong>
        <p>{notice.text}</p>
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={() => setState({ notice: undefined })}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
