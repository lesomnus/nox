import { useEffect, useId, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { Glyph } from "../icons";
import {
  nameOf,
  openScreen,
  recentFiles,
  setState,
  useStudio,
} from "../state/store";

/** Open any TSX file of the workspace by its path. */
export function OpenDialog() {
  const open = useStudio((s) => s.dialog === "open");
  const file = useStudio((s) => s.model.file);
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState("");
  const [opening, setOpening] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    setPath("");
    setProblem("");
  }, [open]);
  const close = () => setState({ dialog: undefined });
  const go = async (path: string) => {
    if (!path || opening) return;
    if (path === file) return close();
    setOpening(true);
    try {
      // The page reloads with the new screen.
      if ((await openScreen(path)) === file) close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      input.current?.select();
    } finally {
      setOpening(false);
    }
  };
  const recent = recentFiles().filter((f) => f !== file);
  return (
    <Dialog open={open} onClose={close} initialFocus={input} className="quick">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go(path.trim());
        }}
      >
        <DialogHeader>
          <DialogTitle>Open file</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <input
            ref={input}
            type="text"
            aria-label="Path of a TSX file"
            aria-invalid={!!problem || undefined}
            aria-describedby={id}
            placeholder="src/pages/home.tsx"
            autoComplete="off"
            spellCheck={false}
            value={path}
            onChange={(e) => {
              setPath(e.target.value);
              setProblem("");
            }}
          />
          <p id={id} className="open-hint" data-problem={!!problem}>
            {problem ||
              "Relative to the workspace. The file must export a component by default."}
          </p>
          {recent.length > 0 && (
            <ul aria-label="Recent files" className="recent">
              {recent.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    data-nox-focus-ring="inset"
                    onClick={() => void go(path)}
                  >
                    <Glyph name="frame" size={14} />
                    <span>{nameOf(path)}</span>
                    <small>{path}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="solid" disabled={!path.trim()}>
            Open
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
