import { ScrollArea } from "@lesomnus/nox";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import { iconOf } from "../layers/layers";
import { useIssues } from "../state/issues";
import { layerById, select, setMode, useStudio } from "../state/store";
import { showCode } from "./reveal";

/** What to finish before the screen is used, linked to the layers. */
export function IssuesPanel() {
  const issues = useIssues();
  const state = useStudio((s) => s);
  return (
    <ScrollArea scrollbarLabel="Scroll issues">
      {issues.length ? (
        <ul className="issues">
          {issues.map(({ layer: id, line, message }, index) => {
            const layer = id ? layerById(state, id) : undefined;
            return (
              <li key={index}>
                <button
                  type="button"
                  data-nox-focus-ring="inset"
                  onClick={() => {
                    if (!layer) return showCode(line);
                    setMode("design");
                    select(layer.id);
                    reveal(layer.id);
                  }}
                >
                  <Glyph name={layer ? iconOf(layer) : "code"} size={14} />
                  <span>{message}</span>
                  <small>line {line}</small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="panel-empty">
          No issues. Labels, alternative text, handlers, nesting and imports are
          checked after every change.
        </p>
      )}
    </ScrollArea>
  );
}
