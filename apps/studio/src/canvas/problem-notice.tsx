import { Button } from "@lesomnus/nox";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { nameOf, setState, undo, useStudio } from "../state/store";
import { dom, useMeasured } from "./dom";
import { retry } from "./frames";
import { useProblems } from "../state/issues";

/** Explains why the canvas is behind the file. The screen under it is the last good version, if there was one. */
export function ProblemNotice() {
  const problems = useProblems();
  const file = useStudio((s) => nameOf(s.model.file));
  const empty = useStudio((s) => !s.model.layers.length);
  const canUndo = useStudio((s) => s.edit.canUndo);
  const shows = useMeasured(() =>
    dom.link?.mirror?.nodes.some((node) => node.id) ? 1 : 0,
  );
  if (!problems.length) return null;
  const { stage } = problems[0];
  const shown = problems.slice(0, 3);
  return (
    <div className="problem-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>
          {stage === "syntax"
            ? `${file} has a syntax error`
            : stage === "transform"
              ? `${file} could not be loaded`
              : "This version could not render"}
        </strong>
        {(!empty || stage === "render") && (
          <p>
            {shows
              ? "The canvas shows the last version that worked."
              : "The screen could not be shown yet, so the canvas is empty."}
          </p>
        )}
        <ul>
          {shown.map(({ message, line }, index) => (
            <li key={index}>
              <button
                type="button"
                data-nox-focus-ring=""
                title="Show in the Code panel"
                onClick={() => showCode(line ?? 1)}
              >
                {line && <b>Line {line}</b>}
                <span>{message}</span>
              </button>
            </li>
          ))}
        </ul>
        {problems.length > shown.length && (
          <p>{problems.length - shown.length} more in Issues</p>
        )}
        {stage === "render" && (
          <div className="problem-actions">
            {canUndo && (
              <Button
                type="button"
                variant="outline"
                title="Takes back your last change of this screen"
                onClick={() => void undo()}
              >
                Undo
              </Button>
            )}
            <Button type="button" variant="outline" onClick={retry}>
              Try again
            </Button>
            <Button
              type="button"
              variant="outline"
              title="Give the screen the properties that the app passes to it"
              onClick={() => setState({ dialog: "states" })}
            >
              Preview states…
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
