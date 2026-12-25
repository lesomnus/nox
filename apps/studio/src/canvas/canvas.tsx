import { useEffect, useLayoutEffect, useRef } from "react";
import { Box, Button, ScrollArea } from "@lesomnus/nox";
import { activeLayer, select, send, useStudio } from "../state/store";
import { clearPreview, findNode, preview } from "./preview";

export function Canvas() {
  const Screen = useStudio((s) => s.Screen);
  const staged = useStudio((s) => s.staged);
  const active = useStudio(activeLayer);
  const revision = useStudio((s) => s.model.revision);
  const design = useStudio((s) => s.mode === "design");
  const stage = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    width: number;
    revision: string;
    id: string;
    scale: number;
  } | null>(null);
  const resized = (d: { x: number; width: number; scale: number }, x: number) =>
    Math.max(1, Math.round(d.width + d.scale * (x - d.x)));

  useLayoutEffect(() => {
    if (!staged) return;
    const node = findNode(staged.from);
    const to = findNode(staged.to);
    const parent = node?.parentNode;
    if (!node || !to || !parent || parent !== to.parentNode) return;
    const originalNext = node.nextSibling;
    parent.insertBefore(node, staged.after ? to.nextSibling : to);
    return () => {
      if (
        node.parentNode === parent &&
        (!originalNext || originalNext.parentNode === parent)
      )
        parent.insertBefore(node, originalNext);
    };
  }, [staged]);

  useLayoutEffect(() => {
    const el = active && findNode(active.id),
      parent = stage.current,
      outline = frame.current;
    if (!outline) return;
    outline.hidden = !el;
    if (!el || !parent || !design) return;
    const reposition = () => {
      const r = el.getBoundingClientRect(),
        p = parent.getBoundingClientRect();
      Object.assign(outline.style, {
        left: r.left - p.left + parent.scrollLeft + "px",
        top: r.top - p.top + parent.scrollTop + "px",
        width: r.width + "px",
        height: r.height + "px",
      });
      outline.dataset.size = Math.round(r.width) + " × " + Math.round(r.height);
    };
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(parent);
    art.current
      ?.querySelectorAll("[data-nox-node]")
      .forEach((n) => observer.observe(n));
    return () => {
      observer.disconnect();
      clearPreview();
    };
  }, [active, design, Screen, staged]);

  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !drag.current) return;
      drag.current = null;
      clearPreview();
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);

  const width = active?.fields.find((f) => f.name === "width");
  return (
    <ScrollArea
      role="main"
      className="studio-canvas"
      horizontalScrollbar
      scrollbarLabel="Scroll canvas"
      horizontalScrollbarLabel="Scroll canvas horizontally"
      contentClassName="canvas-content"
    >
      <Box ref={stage} className="stage" padding={48}>
        <div
          ref={art}
          className="art"
          onClickCapture={(e) => {
            if (!design) return;
            e.preventDefault();
            e.stopPropagation();
            const id = (e.target as Element).closest<HTMLElement>(
              "[data-nox-node]",
            )?.dataset.noxNode;
            if (id) select(id);
          }}
        >
          <Screen />
        </div>
        {design && active && (
          <div className="outline" ref={frame} data-label={active.name}>
            {width && !width.locked && (
              <Button
                type="button"
                effect="none"
                className="handle"
                aria-label="Resize width"
                onPointerDown={(e) => {
                  const element = findNode(active.id);
                  if (!element) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    id: active.id,
                    x: e.clientX,
                    width: element.getBoundingClientRect().width,
                    revision,
                    scale: element.parentElement === art.current ? 2 : 1,
                  };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (d && d.revision === revision)
                    preview(active.id, "width", resized(d, e.clientX));
                }}
                onPointerUp={(e) => {
                  const d = drag.current;
                  drag.current = null;
                  clearPreview();
                  if (d && d.id === active.id && d.x !== e.clientX)
                    void send({
                      type: "set",
                      id: d.id,
                      name: "width",
                      value: resized(d, e.clientX),
                      revision: d.revision,
                    });
                }}
                onPointerCancel={() => {
                  drag.current = null;
                  clearPreview();
                }}
              />
            )}
          </div>
        )}
      </Box>
    </ScrollArea>
  );
}
