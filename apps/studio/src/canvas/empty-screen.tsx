import { Button } from "@lesomnus/nox";
import { Glyph } from "../icons";
import { templates, type Template } from "../palette/templates";
import { useProblems } from "../state/issues";
import { isBare, ROOT } from "../state/nesting";
import { openInsert, run, useStudio } from "../state/store";

const start = ({ jsx, label }: Template) =>
  run(
    { type: "paste", id: ROOT, source: jsx },
    { follow: "new", summary: `Start with ${label}` },
  );
const [blank, ...others] = templates;

/** Where to start when the screen shows nothing. Components can be dropped on it as well. */
export function EmptyScreen() {
  const empty = useStudio(
    (s) =>
      (!!s.model.empty ||
        (s.model.layers.length > 0 && isBare(s.model.layers))) &&
      s.mode === "design" &&
      !s.tool &&
      !s.drag,
  );
  const problems = useProblems();
  if (!empty || problems.length) return null;
  return (
    <section className="empty-screen" aria-label="Empty screen">
      <div onPointerDown={(e) => e.stopPropagation()}>
        <strong>This screen is empty</strong>
        <p>Start with a Stack, pick a template, or drag in a component.</p>
        <Button type="button" variant="solid" onClick={() => void start(blank)}>
          Start with a Stack
        </Button>
        <div role="group" aria-label="Templates">
          {others.map((template) => (
            <button
              key={template.id}
              type="button"
              data-nox-focus-ring=""
              title={template.description}
              onClick={() => void start(template)}
            >
              <Glyph name={template.glyph} size={18} />
              {template.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="empty-screen-more"
          data-nox-focus-ring=""
          onClick={() => openInsert()}
        >
          All components <kbd>/</kbd>
        </button>
      </div>
    </section>
  );
}
