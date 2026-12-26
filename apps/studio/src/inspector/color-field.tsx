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
import {
  leaveField,
  reset,
  Row,
  useDraft,
  useLeaving,
  useReason,
  type FieldProps,
} from "./fields";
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
/** A color the way the screen shows it, which can have another theme than Studio. */
const inScreen = (value: string) => {
  const css = cssOf(value, "color");
  return dom.link?.mirror?.snapshot.tokens[css] || css;
};

/** A theme color, or any CSS color. Theme colors follow light and dark. */
export function ColorField({ layer, field }: FieldProps) {
  const { name, value } = field;
  // An element of HTML does not know the colors of the theme.
  const themed = "tokens" in field && !!field.tokens;
  const isThemed = (text: Value | undefined) =>
    themed && isToken(text, "color");
  const [open, setOpen] = useState(false);
  const { draft, typing, start, scrub, cancel, save } = useDraft(layer, name);
  const { explain, reason } = useReason();
  const id = useId();
  const property = name === "border" ? "border" : "background";
  /** A color that a class has a name for. */
  const paletteOf = (text: string) =>
    field.palette && Object.hasOwn(field.palette, text)
      ? field.palette[text]
      : undefined;
  // A lone color is a border of its own, which the component draws.
  const written = (text: string) =>
    themed && property === "border" && /\s/.test(text) ? spelled(text) : text;
  const allowed = (typed: string) => {
    const text = written(typed);
    return (
      valid(field, text) &&
      (isThemed(text) || !!paletteOf(text) || CSS.supports(property, text))
    );
  };
  const saved = String(value ?? "");
  const shown =
    draft ?? (themed && property === "border" ? readable(saved) : saved);
  const sample = !allowed(shown)
    ? undefined
    : paletteOf(shown)
      ? paletteOf(shown)
      : property === "border" && !isThemed(shown)
        ? resolveCss("border", written(shown))?.borderTopColor
        : themed
          ? inScreen(shown)
          : shown;
  const picked = useRef<string>(undefined);
  const commit = () => {
    if (picked.current === undefined) return;
    void save(picked.current);
    picked.current = undefined;
  };
  /** Save what was typed. A value that is refused goes away together with the focus. */
  const finish = (leaving: boolean) => {
    if (draft === undefined) return;
    const text = draft.trim();
    if (text === "" && (value !== undefined || isMixed(field)))
      return void save(undefined);
    if (allowed(text)) return void save(written(text));
    if (text)
      explain(
        `“${text.slice(0, 40)}” is not ${themed ? "a theme color or " : ""}a CSS ${property === "border" ? `border such as 1px solid ${themed ? "line" : "red"}` : "color such as #1e90ff"}.`,
      );
    if (leaving || !text) cancel();
  };
  useLeaving(() => finish(true));
  return (
    <>
      <Row
        label={labelOf(name, layer)}
        htmlFor={id}
        onReset={reset(layer, field)}
      >
        <div
          className="number color"
          data-token={isThemed(value) && draft === undefined}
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
            list={field.palette && `${id}-names`}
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
              if (e.key === "Enter") {
                finish(false);
                e.currentTarget.select();
              } else if (e.key === "Escape") {
                explain("");
                leaveField(e, typing, cancel);
              }
            }}
            onBlur={() => finish(true)}
          />
          {field.palette && (
            <datalist id={`${id}-names`}>
              {Object.keys(field.palette).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          )}
        </div>
      </Row>
      {reason}
      {open && (
        <div className="color-panel">
          {themed && (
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
                  onPointerEnter={() =>
                    previewProps(layer.id, { [name]: token })
                  }
                  onPointerLeave={clearPreview}
                  onClick={() => void setProps(layer.id, { [name]: token })}
                >
                  <i style={{ background: inScreen(token) }} />
                </button>
              ))}
            </div>
          )}
          <div
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            onLostPointerCapture={commit}
          >
            <ColorPicker
              label={`Custom ${name}`}
              value={channels(paletteOf(shown) ?? (shown || undefined))}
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
