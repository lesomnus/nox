import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@lesomnus/nox";
import { Glyph } from "../icons";
import { dom, frameStarts } from "./dom";
import { templatesFor, type Template } from "../palette/templates";
import { useApp, usesNox } from "../state/app";
import { useProblems } from "../state/issues";
import { isEmpty, ROOT } from "../state/nesting";
import { openInsert, run, useStudio } from "../state/store";

const start = ({ jsx, label }: Template) =>
  run(
    // Only components of Nox can be pasted. The other templates are for a new file.
    usesNox()
      ? { type: "paste", id: ROOT, source: jsx }
      : { type: "insert", id: ROOT, name: "main" },
    { follow: "new", summary: `Start with ${label}` },
  );

/** Around the card. */
const EDGE = 16;
/** The label above a frame, with the space below it. */
const LABEL = 30;

/**
 * Hangs the card over the active frame, below the names of the frames. Without enough room there
 * it goes above them.
 */
function usePlace(clear = false) {
  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, room: 0, high: 0 });
  useLayoutEffect(() => {
    const { current } = card;
    const area = current?.parentElement;
    if (!current || !area) return;
    const measure = () =>
      setSize({
        width: current.offsetWidth,
        height: current.offsetHeight,
        room: area.clientWidth,
        high: area.clientHeight,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(current);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);
  const view = useStudio((s) => s.view);
  const width = useStudio((s) => s.frameWidth);
  const start = useStudio((s) => frameStarts(s.frames)[s.frame] ?? 0);
  const within = (at: number, length: number, room: number) =>
    Math.round(Math.max(EDGE, Math.min(at, room - length - EDGE)));
  // Nothing in the frame is covered where there is room below it.
  const under = view.y + (dom.link?.height.shown ?? 0) * view.zoom + EDGE;
  const middle = view.x + (start + width / 2) * view.zoom;
  const below = view.y + EDGE;
  const above = view.y - LABEL - size.height;
  const fits = below + size.height + EDGE <= size.high;
  return {
    card,
    style: {
      left: within(middle - size.width / 2, size.width, size.room),
      top: within(
        clear && under + size.height + EDGE <= size.high
          ? under
          : fits || above < EDGE
            ? below
            : above,
        size.height,
        size.high,
      ),
    },
  };
}

/** Where to start when the screen shows nothing. Components can be dropped on it as well. */
export function EmptyScreen() {
  const { withoutNox } = useApp();
  const root = useStudio((s) => {
    const [root, ...others] = s.model.layers;
    const holds =
      root?.container &&
      !others.length &&
      (!root.html || withoutNox) &&
      !root.fragment;
    const text = root?.fields.some((f) => f.name === "content" && f.value);
    return holds && !text && s.mode === "design" && !s.tool && !s.drag
      ? root.name
      : undefined;
  });
  const empty = useStudio(
    (s) => isEmpty(s.model) && s.mode === "design" && !s.tool && !s.drag,
  );
  const problems = useProblems();
  if (problems.length) return null;
  return empty ? <Card /> : root ? <Start root={root} /> : null;
}
/** For a screen that has nothing but the container that everything goes into. */
function Start({ root }: { root: string }) {
  // The container has its own button to add something.
  const { card, style } = usePlace(true);
  return (
    <section className="empty-screen" aria-label="Start here">
      <div ref={card} style={style} onPointerDown={(e) => e.stopPropagation()}>
        <strong>Nothing here yet</strong>
        <p>
          What you add goes into the {root}. Drag in a component, or press{" "}
          <kbd>T</kbd> for a text.
        </p>
        <Button type="button" variant="solid" onClick={() => openInsert()}>
          Add a component <kbd>/</kbd>
        </Button>
      </div>
    </section>
  );
}
function Card() {
  const { withoutNox } = useApp();
  const [blank, ...others] = templatesFor(!withoutNox);
  const first = withoutNox ? "an empty main element" : "a Stack";
  const { card, style } = usePlace();
  return (
    <section className="empty-screen" aria-label="Empty screen">
      <div ref={card} style={style} onPointerDown={(e) => e.stopPropagation()}>
        <strong>This screen is empty</strong>
        <p>
          Start with {first},{withoutNox ? "" : " pick a template,"} or drag in
          a component.
        </p>
        <Button type="button" variant="solid" onClick={() => void start(blank)}>
          Start with {first}
        </Button>
        {!withoutNox && (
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
        )}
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
