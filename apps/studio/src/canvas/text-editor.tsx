import { useLayoutEffect, useRef } from "react";
import { getState, setProps, setState, useStudio } from "../state/store";
import { fieldOf } from "./edits";
import { nodeOf, rectOf } from "./dom";
import { textNode } from "./pick";

/** Edit literal text on top of the element that shows it. */
export function TextEditor({ id }: { id: string }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const view = useStudio((s) => s.view);
  const layer = getState().model.layers.find((l) => l.id === id);
  const name = useStudio((s) => s.editingField ?? "content");
  const value = String(fieldOf(layer, name)?.value ?? "");
  const owner = nodeOf(id, getState().instance);
  // The text can be deeper inside, next to an icon for example.
  const node =
    owner && name !== "content" ? (textNode(owner, value) ?? owner) : owner;
  const revision = useRef(getState().model.revision);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  if (!node || !layer) return null;
  const rect = rectOf(node);
  const style = getComputedStyle(node);
  const close = () => setState({ editing: undefined });
  return (
    <textarea
      ref={input}
      className="text-editor"
      data-idle="false"
      aria-label={`Edit ${layer.name} text`}
      defaultValue={value}
      maxLength={512}
      rows={1}
      style={{
        left: view.x + rect.x * view.zoom,
        top: view.y + rect.y * view.zoom,
        width: Math.max(rect.width + 2, 60),
        height: rect.height,
        transform: `scale(${view.zoom})`,
        font: style.font,
        letterSpacing: style.letterSpacing,
        lineHeight: style.lineHeight,
        textAlign: style.textAlign as "left",
        color: style.color,
        paddingLeft: style.paddingLeft,
        paddingTop: style.paddingTop,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          close();
          document.querySelector<HTMLElement>(".viewport")?.focus();
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const text = e.currentTarget.value;
        close();
        if (text !== value)
          void setProps(id, { [name]: text }, revision.current);
      }}
    />
  );
}
