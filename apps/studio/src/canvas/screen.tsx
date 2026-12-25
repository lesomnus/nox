import { useLayoutEffect, useMemo } from "react";
import { ScreenBoundary } from "../client/react";
import type { EditSession } from "../client";
import { isInline } from "../state/nesting";
import { useStudio } from "../state/store";
import { dom, watchGeometry } from "./dom";
import { draw } from "./preview";

const art = {
  get current() {
    return dom.art;
  },
  set current(node) {
    dom.art = node;
  },
};

/** The running screen. Studio adds attributes and styles, never elements. */
export function Artboard({ edit }: { edit: EditSession }) {
  const screen = useStudio((s) => s.screen);
  const overlay = useStudio((s) => s.edit.overlay);
  const design = useStudio((s) => s.mode === "design");
  const inert = useStudio((s) => s.mode === "design" && !s.passing);
  const width = useStudio((s) => s.frameWidth);
  const layers = useStudio((s) => s.model.layers);

  // Stays the same element, so that Studio never renders the app on its own account.
  const running = useMemo(
    () => <ScreenBoundary edit={edit} root={art} screen={screen} />,
    [edit, screen],
  );
  useLayoutEffect(draw, [overlay, screen]);
  useLayoutEffect(() => (dom.art ? watchGeometry(dom.art) : undefined), []);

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
      <div
        ref={(node) => {
          dom.art = node;
        }}
        className="art"
        data-design={design || undefined}
        inert={inert}
        style={{ width }}
      >
        {running}
      </div>
    </>
  );
}
