import { useId, useRef, useState } from "react";
import { ColorPicker } from "@lesomnus/nox";
import { dom } from "../canvas/dom";
import {
  clearPreview,
  cssOf,
  isToken,
  previewProps,
  resolveCss,
  tokensOf,
} from "../canvas/preview";
import { valid } from "../source/value";
import { setProps, type Value } from "../state/store";
import { reset, Row, useDraft, useReason, type FieldProps } from "./fields";
import { isMixed } from "./merge";
import { labelOf } from "./sections";

/** Channels of a color as the browser draws it with the current theme. */
function channels(value: Value | undefined) {
  if (value === undefined) return undefined;
  const known = cssOf(value, "color");
  const css =
    dom.link?.mirror?.snapshot.tokens[known] ??
    resolveCss("color", known)?.color ??
    "";
  const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return css.startsWith("rgb") ? { r, g, b, a } : undefined;
}
const hex = ({
  r,
  g,
  b,
  a = 1,
}: {
  r: number;
  g: number;
  b: number;
  a?: number;
}) =>
  "#" +
  [r, g, b, ...(a < 1 ? [a * 255] : [])]
    .map((part) => Math.round(part).toString(16).padStart(2, "0"))
    .join("");

/** `2px dashed brand` in CSS, where the names of theme colors mean nothing. */
const spelled = (text: string) =>
  text.replace(/(^|\s)([\w-]+)(?=\s|$)/g, (all, space: string, word: string) =>
    isToken(word, "color") ? space + cssOf(word, "color") : all,
  );
/** The same the other way around, for people to read. */
const readable = (css: string) =>
  tokensOf("color").reduce(
    (text, token) => text.replaceAll(cssOf(token, "color"), token),
    css,
  );

/** A theme color, or any CSS color. Theme colors follow light and dark. */
export function ColorField({ layer, field }: FieldProps) {
  const { name, value } = field;
  const [open, setOpen] = useState(false);
  const { draft, typing, start, scrub, cancel, save } = useDraft(layer, name);
  const cancelled = useRef(false);
  const { explain, reason } = useReason();
  const id = useId();
  const property = name === "border" ? "border" : "background";
  // A lone color is a border of its own, which the component draws.
  const written = (text: string) =>
    property === "border" && /\s/.test(text) ? spelled(text) : text;
  const allowed = (typed: string) => {
    const text = written(typed);
    return (
      valid(field, text) &&
      (isToken(text, "color") || CSS.supports(property, text))
    );
  };
  const shown =
    draft ??
    (property === "border"
      ? readable(String(value ?? ""))
      : String(value ?? ""));
  const sample = !allowed(shown)
    ? undefined
    : property === "border" && !isToken(shown, "color")
      ? resolveCss("border", written(shown))?.borderTopColor
      : cssOf(shown, "color");
  const picked = useRef<string>(undefined);
  const commit = () => {
    if (picked.current === undefined) return;
    void save(picked.current);
    picked.current = undefined;
  };
  return (
    <>
      <Row label={labelOf(name)} htmlFor={id} onReset={reset(layer, field)}>
        <div
          className="number color"
          data-token={isToken(value, "color") && draft === undefined}
        >
          <button
            type="button"
            className="swatch"
            data-nox-focus-ring=""
            aria-label={`Choose ${name}`}
            aria-expanded={open}
            data-empty={!sample}
            onClick={() => setOpen(!open)}
          >
            <i style={{ background: sample }} />
          </button>
          <input
            id={id}
            aria-label={name}
            type="text"
            maxLength={256}
            placeholder={
              isMixed(field) ? "Mixed" : name === "color" ? "Inherit" : "None"
            }
            data-idle={!typing}
            aria-invalid={
              (!!draft?.trim() && !allowed(draft.trim())) || undefined
            }
            value={shown}
            onChange={(e) => {
              const text = e.target.value;
              start(text);
              explain("");
              if (allowed(text.trim()))
                previewProps(layer.id, { [name]: written(text.trim()) });
              else clearPreview();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancelled.current = true;
                cancel();
              }
              if (e.key === "Enter" || e.key === "Escape")
                e.currentTarget.blur();
            }}
            onBlur={() => {
              if (cancelled.current || draft === undefined) {
                cancelled.current = false;
                return;
              }
              const text = draft.trim();
              if (text === "" && (value !== undefined || isMixed(field)))
                void save(undefined);
              else if (allowed(text)) void save(written(text));
              else {
                if (text)
                  explain(
                    `“${text.slice(0, 40)}” is not a theme color or a CSS ${property === "border" ? "border such as 1px solid line" : "color such as #1e90ff"}.`,
                  );
                cancel();
              }
            }}
          />
        </div>
      </Row>
      {reason}
      {open && (
        <div className="color-panel">
          <div role="group" aria-label={`${name} theme colors`}>
            {tokensOf("color").map((token) => (
              <button
                key={token}
                type="button"
                className="swatch"
                data-nox-focus-ring=""
                aria-label={`${name} ${token}`}
                aria-pressed={value === token}
                title={token}
                onPointerEnter={() => previewProps(layer.id, { [name]: token })}
                onPointerLeave={clearPreview}
                onClick={() => void setProps(layer.id, { [name]: token })}
              >
                <i style={{ background: cssOf(token, "color") }} />
              </button>
            ))}
          </div>
          <div
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            onLostPointerCapture={commit}
          >
            <ColorPicker
              label={`Custom ${name}`}
              value={channels(shown || undefined)}
              onChange={(color) => {
                const color6 = hex(color);
                picked.current =
                  property === "border" ? `1px solid ${color6}` : color6;
                scrub(picked.current, picked.current);
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
