import { useLayoutEffect, useMemo, useState } from "react";
import { ScreenBoundary } from "../client/react";
import type { EditSession } from "../client";
import { isInline } from "../state/nesting";
import { useStudio } from "../state/store";
import { dom, watchGeometry } from "./dom";
import { draw } from "./preview";
import { frameStarts } from "./view";

/** The running screen at one width. Studio adds attributes and styles, never elements. */
function Frame({
  edit,
  index,
  width,
  left,
}: {
  edit: EditSession;
  index: number;
  width: number;
  left: number;
}) {
  const screen = useStudio((s) => s.screen);
  const design = useStudio((s) => s.mode === "design");
  const inert = useStudio((s) => s.mode === "design" && !s.passing);
  const active = useStudio((s) => s.frame === index);
  const [art] = useState(() => ({
    get current() {
      return dom.arts[index];
    },
    set current(node) {
      dom.arts[index] = node;
    },
  }));
  // Stays the same element, so that Studio never renders the app on its own account.
  const running = useMemo(
    () => <ScreenBoundary edit={edit} root={art} screen={screen} />,
    [edit, screen, art],
  );
  useLayoutEffect(
    () => (art.current ? watchGeometry(art.current) : undefined),
    [art],
  );
  return (
    <div
      ref={art}
      className="art"
      data-frame={index}
      data-active={active}
      data-design={design || undefined}
      inert={inert}
      style={{ width, left }}
    >
      {running}
    </div>
  );
}

/** Every frame with the screen in it. */
export function Artboard({ edit }: { edit: EditSession }) {
  const screen = useStudio((s) => s.screen);
  const overlay = useStudio((s) => s.edit.overlay);
  const layers = useStudio((s) => s.model.layers);
  const frames = useStudio((s) => s.frames);
  const starts = frameStarts(frames);
  useLayoutEffect(draw, [overlay, screen, frames]);

  // An empty container has no size, so give it one while designing.
  const empty = layers
    .filter((l) => l.container && !isInline(l))
    .map((l) => `.art[data-design] [data-nox-node="${l.id}"]:empty`)
    .join(",");
  return (
    <>
      {empty && (
        <style>{`${empty}{min-width:48px;min-height:32px;outline:1px dashed var(--studio-empty);outline-offset:-1px}`}</style>
      )}
      {frames.map((width, index) => (
        <Frame
          key={index}
          edit={edit}
          index={index}
          width={width}
          left={starts[index]}
        />
      ))}
    </>
  );
}
