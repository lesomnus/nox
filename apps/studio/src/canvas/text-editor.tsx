import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { textClosed, textTaken } from "../state/guard";
import { makeLink, whyNoLink } from "../state/link";
import { isContent } from "../state/runs";
import {
  getState,
  holderOf,
  isLocked,
  layerById,
  notify,
  potentialLayers,
  saveText,
  setState,
  startText,
  typedIn,
  typeText,
  useStudio,
  type Rect,
  type TextEdit,
  nameOfLayer,
} from "../state/store";
import type { Look } from "../frame/protocol";
import { nodeOf, rectOf, right } from "./dom";
import { rectOfSpot, spotOf } from "./pick";

type Place = { rect: Rect; padding: Look["padding"]; style: Look["text"] } & {
  /** How wide the text can get before it wraps. */
  room: number;
};
function placeOf({ id, instance, nth, value }: TextEdit): Place | undefined {
  const owner = id ? nodeOf(id, instance) : undefined;
  // The text can be deeper inside, next to an icon for example.
  const spot = owner && value ? spotOf(owner, value, nth) : undefined;
  const node = spot?.node ?? owner;
  if (!node) return;
  // Next to other text or elements it is only a part of what the element shows.
  const part = !!node.spots.length;
  const rect = part && spot ? rectOfSpot(spot) : rectOf(node);
  const { parent } = node;
  const around = parent && rectOf(parent);
  const room = around
    ? right(around) -
      parent.look.padding.right -
      parent.look.border.right -
      rect.x
    : rect.width;
  const { text: style } = node.look;
  const none = { left: 0, right: 0, top: 0, bottom: 0 };
  const padding = part ? none : node.look.padding;
  return { rect, padding, style, room: Math.max(room, rect.width) };
}
/** Where the last editor was, for one that comes back after its layer is gone. */
let lastPlace: Place | undefined;

/** Makes room for everything that is typed, as the element itself will. */
function grow(input: HTMLTextAreaElement, { rect, room }: Place) {
  const { style } = input;
  style.whiteSpace = "pre";
  style.width = "0";
  const wide = input.scrollWidth + 2;
  style.whiteSpace = "";
  style.width = `${Math.min(Math.max(wide, rect.width + 2, 24), Math.max(room, 60))}px`;
  style.height = "0";
  style.height = `${Math.max(input.scrollHeight, rect.height)}px`;
}

/**
 * Edit literal text on top of the element that shows it. Enter, Escape and a click elsewhere save
 * it. The editor stays while the file changes, and nothing that was typed is lost.
 */
export function TextEditor({ edit }: { edit: TextEdit }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const view = useStudio((s) => s.view);
  const holder = useStudio((s) =>
    isLocked(s) ? holderOf(s)?.label : undefined,
  );
  const name = useStudio((s) => {
    const layer = layerById(s, edit.id);
    return layer && nameOfLayer(layer);
  });
  const closing = useRef(false);
  const [isPart, setIsPart] = useState(false);
  const [first] = useState(() => typedIn(edit));
  const place = placeOf(edit) ?? lastPlace;
  lastPlace = place;

  useLayoutEffect(() => {
    const { current } = input;
    // One that comes back does not take the keyboard from what somebody does now.
    if (!edit.lost) {
      current?.focus();
      if (edit.draft === undefined) current?.select();
      else current?.setSelectionRange(first.length, first.length);
    }
    return () => {
      // Whoever is typing does not know yet that the editor is gone.
      if (closing.current) textClosed();
      else if (document.activeElement === current) textTaken();
    };
  }, []);
  useLayoutEffect(() => {
    if (input.current && place) grow(input.current, place);
  });
  useEffect(() => {
    // React misses it after a focus that comes from an effect.
    const look = () => {
      if (!input.current) return;
      const { selectionStart, selectionEnd, value } = input.current;
      const length = selectionEnd - selectionStart;
      setIsPart(length > 0 && length < value.length);
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);
  const now = () => getState().editing ?? edit;
  const save = (chosen = now()) => {
    closing.current = true;
    void saveText(chosen, input.current?.value ?? first);
  };
  const commit = () => {
    if (closing.current) return;
    const { lost } = now();
    if (lost && lost !== "waits") return;
    if (!isLocked(getState())) return save();
    if (input.current?.value !== edit.value)
      return setState({ editing: { ...now(), lost: "waits" } });
    discard();
  };
  const discard = () => {
    closing.current = true;
    setState({ editing: undefined });
    document.querySelector<HTMLElement>(".viewport")?.focus();
  };
  // Whoever had the file is done with it.
  const linked = () => {
    const { selectionStart: start, selectionEnd: end, value } = input.current!;
    const { id, field, lost } = now();
    if (closing.current || lost || start === end) return;
    const layer = potentialLayers().find((l) => l.id === id);
    const problem = layer && whyNoLink(layer, field);
    if (problem) return notify(problem);
    discard();
    void makeLink(id, field, { text: value, start, end })?.then((done) => {
      // What was typed is not lost with the link.
      if (!done && !getState().editing) startText(id, field, { draft: value });
    });
  };
  const free = !holder && edit.lost === "waits";
  useEffect(() => {
    if (free && document.activeElement !== input.current) commit();
    else if (free) setState({ editing: { ...now(), lost: undefined } });
  }, [free]);
  if (!place) return null;
  const { rect, padding, style } = place;
  const left = view.x + rect.x * view.zoom;
  const top = view.y + rect.y * view.zoom;
  const copy = async () => {
    await navigator.clipboard?.writeText(input.current!.value).then(
      () => notify("Copied your text."),
      () => {
        // Without the permission it can still be copied by hand.
        input.current?.focus();
        input.current?.select();
      },
    );
  };
  const why = {
    changed: `Somebody changed this text to “${edit.now ?? ""}” meanwhile.`,
    gone: "This layer is gone. Your text is only here.",
    refused: "Your text was not saved.",
    waits: `${holder ?? "Somebody"} is editing this file. Your text is saved when that is done.`,
  };
  return (
    <>
      <textarea
        ref={input}
        className="text-editor"
        data-idle="false"
        data-lost={edit.lost}
        aria-label={`Edit ${name ?? "removed"} text`}
        defaultValue={first}
        maxLength={10_000}
        rows={1}
        style={{
          left,
          top,
          transform: `scale(${view.zoom})`,
          ...style,
          textAlign: style?.textAlign as "left",
          paddingLeft: padding.left,
          paddingRight: padding.right,
          paddingTop: padding.top,
          paddingBottom: padding.bottom,
        }}
        onChange={(e) => {
          typeText(edit.key, e.currentTarget.value);
          grow(e.currentTarget, place);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if ((e.ctrlKey || e.metaKey) && e.key === "k") {
            e.preventDefault();
            return linked();
          }
          if (e.key !== "Escape" && e.key !== "Enter") return;
          e.preventDefault();
          commit();
          if (closing.current)
            document.querySelector<HTMLElement>(".viewport")?.focus();
        }}
        onBlur={commit}
      />
      {isPart && !edit.lost && isContent(edit.field) && (
        <div
          className="text-lost"
          data-tools=""
          style={{ left, top }}
          // The text keeps the focus and what is selected in it.
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" tabIndex={-1} onClick={linked}>
            Make it a link
          </button>
        </div>
      )}
      {edit.lost && (
        <div
          className="text-lost"
          role="alert"
          style={{ left, top }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <p>{why[edit.lost]}</p>
          {(edit.lost === "changed" || edit.lost === "refused") && (
            <button
              type="button"
              onClick={() =>
                save({
                  ...now(),
                  value: edit.now ?? edit.value,
                  now: undefined,
                })
              }
            >
              {edit.lost === "changed" ? "Use mine" : "Try again"}
            </button>
          )}
          <button type="button" onClick={() => void copy()}>
            Copy mine
          </button>
          <button type="button" onClick={discard}>
            Discard mine
          </button>
        </div>
      )}
    </>
  );
}
