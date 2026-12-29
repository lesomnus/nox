import { useEffect, useState } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { stepElsewhere } from "../state/screens";
import { isWithout, nameOf, setState, useStudio } from "../state/store";

/** Undo and redo stay in the open file. Tells what comes next, and offers to go there. */
export function StuckNotice() {
  const stuck = useStudio((s) => s.stuck);
  // A file that comes back has its steps again.
  const lost = useStudio((s) => !!s.stuck && isWithout(s.stuck.entry));
  const [held, setHeld] = useState(false);
  const only = !!stuck && (stuck.gone || lost);
  useEffect(() => {
    if (!stuck || held) return;
    const timer = setTimeout(
      () => setState({ stuck: undefined }),
      // Somebody has to read it and then get to the button. History says the same.
      only ? 8000 : 15_000,
    );
    return () => clearTimeout(timer);
  }, [stuck, only, held]);
  if (!stuck) return null;
  const { op, entry, gone, waiting } = stuck;
  const files = entry.documents.map((d) => nameOf(d.path));
  const done = op === "undo" ? "undone" : "redone";
  return (
    <div
      className="away-notice"
      role="status"
      aria-label="Undo and redo"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <Glyph name={op} />
      <div>
        <strong>
          {gone || lost
            ? `“${entry.summary}” cannot be ${done}`
            : waiting
              ? `“${waiting.summary}” has to wait`
              : `Nothing more to ${op} in this file`}
        </strong>
        <p>
          {lost
            ? `${files.join(", ")} was deleted since.`
            : gone
              ? `${files.join(", ")} was saved outside Studio since.`
              : `The next step is “${entry.summary}” in ${files.join(", ")}.`}
        </p>
        {!gone && !lost && (
          <Button type="button" onClick={() => void stepElsewhere()}>
            Open {files[0]} and {op}
          </Button>
        )}
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={() => setState({ stuck: undefined })}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
