import { memo, useRef } from "react";
import type { Layer } from "../../../../tooling/catalog";
import { Glyph } from "../icons";
import { isRun } from "../state/runs";
import { scopeOf } from "../state/shared";
import { propOf } from "../state/slots";
import type { Mark } from "../state/marks";
import { colorOf, type Other } from "../state/others";
import { getState, nameField, nameOfLayer } from "../state/store";

/** The text of a layer, or else the property that tells it from others. */
export const labelOf = (layer: Layer) => {
  const content = layer.fields.find((f) => f.name === "content")?.value;
  return String(content || layer.label || "");
};

/** Stacks show the direction they lay out their children in. */
export const iconOf = (layer: Layer) =>
  layer.name === "Stack" &&
  layer.fields.find((f) => f.name === "direction")?.value === "row"
    ? "StackRow"
    : layer.name;

type Looks = {
  id: string;
  name: string;
  component: string;
  icon: string;
  text: string;
  line: number;
  depth: number;
  /** What code decides about the layer. */
  code: string;
  repeated: boolean;
  /** The property of its parent that it is the value of. */
  prop: string;
};
/** What a row shows of its layer. Every version has new layers, which mostly look the same. */
export function looks(layer: Layer): Looks {
  const shared = scopeOf(layer);
  // All of an open component is in every use of it, which its name on the canvas says.
  const scope =
    shared === "definition" && getState().component ? undefined : shared;
  const locked = layer.fields.filter(
    (f) =>
      f.locked &&
      !isRun(f.name) &&
      f !== nameField(layer) &&
      // Classes are often put together in code, which leaves everything else to edit.
      f.name !== "className",
  );
  return {
    id: layer.id,
    name: nameOfLayer(layer),
    component: layer.name,
    icon: iconOf(layer),
    text: labelOf(layer),
    line: layer.line,
    depth: layer.depth,
    code: scope
      ? `${layer.placement?.reason ?? "In more than one place"}. One element for all of them`
      : locked.length
        ? `Set in code: ${locked.map((f) => f.name).join(", ")}`
        : "",
    repeated: !!scope,
    prop: propOf(layer) ?? "",
  };
}

/** Called with the ID of the row. They stay the same objects between renders. */
export type RowHandlers = {
  click(e: React.MouseEvent, id: string): void;
  hover(id: string): void;
  keys(e: React.KeyboardEvent, id: string): void;
  toggle(id: string): void;
  menu(e: React.MouseEvent, id: string): void;
  grab(e: React.DragEvent, id: string): void;
  release(): void;
  /** Show it while designing, or stop that. */
  expose(id: string): void;
  /** Let clicks on the canvas through, or stop that. */
  lock(id: string): void;
  /** Leave it out of the canvas, or stop that. */
  hide(id: string): void;
  rename(id: string): void;
  /** Without a name, everything stays. */
  renamed(id: string, name?: string): void;
};

const marked: Record<Mark, string> = {
  added: "Added by the agent",
  wrapped: "Put around others by the agent",
  moved: "Moved by the agent",
  changed: "Changed by the agent",
};

type RowProps = Looks & {
  /** Whether there is something inside. */
  parent: boolean;
  open: boolean;
  moving: boolean;
  hovered: boolean;
  selected: boolean;
  nest?: "inside" | "before" | "after";
  tabStop: boolean;
  draggable: boolean;
  renaming: boolean;
  /** Whether it is shown while designing, if it is something that opens. */
  exposed?: boolean;
  /** Clicks go through it, and the canvas leaves it out. `around` is about a layer around it. */
  held: "" | "own" | "around";
  hidden: "" | "own" | "around";
  design: boolean;
  /** What the agent did to it. */
  mark?: Mark;
  others: Other[];
  drop?: "before" | "after";
  dropHeight: number;
  handlers: RowHandlers;
};

/** What is typed as a name. The input starts again if its layer gets another ID meanwhile. */
let typedName: string | undefined;
export const forgetName = () => void (typedName = undefined);
function NameInput({
  id,
  name,
  component,
  renamed,
}: {
  id: string;
  name: string;
  component: string;
  renamed: RowHandlers["renamed"];
}) {
  const done = useRef(false);
  const finish = (name?: string) => {
    if (done.current) return;
    done.current = true;
    renamed(id, name);
  };
  return (
    <input
      className="layer-rename"
      aria-label="Layer name"
      placeholder={component}
      defaultValue={typedName ?? (name === component ? "" : name)}
      maxLength={100}
      autoFocus
      onFocus={(e) => {
        const { length } = e.currentTarget.value;
        if (typedName === undefined) e.currentTarget.select();
        else e.currentTarget.setSelectionRange(length, length);
      }}
      onChange={(e) => void (typedName = e.currentTarget.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish();
      }}
    />
  );
}

/** A button that shows once the pointer or the keyboard is on the row, and stays while it is on. */
function Switch({
  on,
  label,
  title,
  icon,
  press,
}: {
  on: "" | "own" | "around";
  label: string;
  title: string;
  icon: string;
  press: () => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className="layer-open layer-switch"
      data-on={on || undefined}
      aria-pressed={on === "own"}
      aria-label={label}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        press();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Glyph name={icon} size={12} />
    </button>
  );
}

export const Row = memo(
  function Row({
    id,
    name,
    component,
    icon,
    text,
    line,
    depth,
    code,
    repeated,
    prop,
    parent,
    open,
    moving,
    hovered,
    selected,
    nest,
    tabStop,
    draggable,
    renaming,
    exposed,
    held,
    hidden,
    design,
    mark,
    others,
    drop,
    dropHeight,
    handlers,
  }: RowProps) {
    const what = name === component ? name : `${name} (${component})`;
    return (
      <>
        <div
          role="treeitem"
          className="layer"
          data-layer={id}
          data-moving={moving}
          data-hovered={hovered}
          data-nest={nest}
          data-out={!!hidden || undefined}
          aria-level={depth + 1}
          aria-selected={selected}
          aria-expanded={parent ? open : undefined}
          tabIndex={tabStop ? 0 : -1}
          style={{ "--depth": depth } as React.CSSProperties}
          title={`${what}${text ? ` “${text}”` : ""}, line ${line}`}
          // Dragging would keep text in the input from being selected.
          draggable={draggable && !renaming}
          onDragStart={(e) => handlers.grab(e, id)}
          onDragEnd={() => handlers.release()}
          onContextMenu={(e) => handlers.menu(e, id)}
          onPointerEnter={() => handlers.hover(id)}
          onClick={(e) => handlers.click(e, id)}
          onKeyDown={(e) => handlers.keys(e, id)}
          onDoubleClick={() => handlers.rename(id)}
        >
          <button
            type="button"
            tabIndex={-1}
            className="layer-toggle"
            aria-hidden={!parent}
            aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
            data-open={open}
            disabled={!parent}
            onClick={(e) => {
              e.stopPropagation();
              handlers.toggle(id);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {parent && <Glyph name="chevron" size={12} />}
          </button>
          <Glyph name={icon} size={14} />
          {prop && (
            <span className="layer-prop" title={`The ${prop} of its parent`}>
              {prop}
            </span>
          )}
          {renaming ? (
            <NameInput
              id={id}
              name={name}
              component={component}
              renamed={handlers.renamed}
            />
          ) : (
            <>
              <span
                className="layer-name"
                data-named={name !== component || undefined}
              >
                {name}
              </span>
              <span className="layer-text">{text}</span>
            </>
          )}
          {mark && (
            <span
              className="layer-mark"
              role="img"
              aria-label={marked[mark]}
              title={marked[mark]}
            />
          )}
          {code && (
            <span
              className="layer-badge"
              role="img"
              aria-label={code}
              title={code}
            >
              <Glyph name={repeated ? "repeat" : "code"} size={12} />
            </span>
          )}
          {!renaming && (design || exposed !== undefined) && (
            <span className="layer-buttons">
              {design && (
                <Switch
                  on={held}
                  label={held === "own" ? `Unlock ${name}` : `Lock ${name}`}
                  title={
                    held === "around"
                      ? "A layer around it is locked."
                      : "Clicks on the canvas go through a locked layer. This does not change the file."
                  }
                  icon={held ? "lock" : "unlock"}
                  press={() => handlers.lock(id)}
                />
              )}
              {design && !(exposed !== undefined && !hidden) && (
                <Switch
                  on={hidden}
                  label={
                    hidden === "own" ? `Stop hiding ${name}` : `Hide ${name}`
                  }
                  title={
                    hidden === "around"
                      ? "A layer around it is hidden."
                      : "Hide while designing. This does not change the file."
                  }
                  icon={hidden ? "eyeOff" : "eye"}
                  press={() => handlers.hide(id)}
                />
              )}
              {exposed !== undefined && !hidden && (
                <button
                  type="button"
                  tabIndex={-1}
                  className="layer-open"
                  aria-pressed={exposed}
                  aria-label={`Show ${name} while designing`}
                  title="Show while designing. This does not change the file."
                  onClick={(e) => {
                    e.stopPropagation();
                    handlers.expose(id);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <Glyph name={exposed ? "eye" : "eyeOff"} size={14} />
                </button>
              )}
            </span>
          )}
          {others.map((other) => (
            <span
              key={other.id}
              className="layer-visitor"
              role="img"
              aria-label={`Selected by ${other.label}`}
              title={`Selected by ${other.label}`}
              style={{ background: colorOf(other) }}
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          className="layer-slot"
          data-drop={drop}
          style={{ height: dropHeight }}
        />
      </>
    );
  },
  ({ others: before, ...a }, { others: after, ...b }) =>
    before.length === after.length &&
    before.every((o, i) => o === after[i]) &&
    Object.entries(a).every(([key, value]) =>
      Object.is(value, b[key as keyof typeof b]),
    ),
);
