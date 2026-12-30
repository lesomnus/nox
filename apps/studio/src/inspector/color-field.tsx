import { useId, useRef, useState } from "react";
import { ColorPicker } from "@lesomnus/nox";
import { dom } from "../canvas/dom";
import {
  clearPreview,
  cssOf,
  isToken,
  resolveCss,
  tokensOf,
} from "../canvas/preview";
import { valid } from "../source/value";
import { previewValues, setValues, typeValues } from "../state/class-values";
import { borderOf, typedBorder } from "../state/shorthand";
import type { Value } from "../state/store";
import {
  closePanel,
  enterField,
  keepsValue,
  leaveField,
  reset,
  Row,
  useDraft,
  useLeaving,
  useReason,
  type FieldProps,
} from "./fields";
import { paletteColor } from "../state/tailwind";
import { isMixed } from "./merge";
import { labelOf, spokenName, within } from "./sections";

/** Channels of a color as the browser draws it with the current theme. */
export function channelsOf(value: Value | undefined) {
  if (value === undefined) return undefined;
  const known = cssOf(value, "color");
  const css = /^rgba?\([\d., ]+\)$/.test(known)
    ? // As a browser says it. Asking for it would lay out the page again.
      known
    : (dom.link?.mirror?.snapshot.tokens[known] ??
      resolveCss("color", known)?.color ??
      "");
  const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return css.startsWith("rgb") ? { r, g, b, a } : undefined;
}
export const hexOf = ({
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
export const spelled = (text: string) =>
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

const isBorder = (name: string) =>
  /(^|\/)border(Top|Right|Bottom|Left)?$/.test(name);
/** `#1e90ff` for a computed color, and nothing for one that cannot be seen. */
export function readableColor(css: string) {
  if (/gradient|url\(/.test(css)) return "Image";
  const color = channelsOf(css);
  return color?.a ? hexOf(color) : "";
}

/** A theme color, or any CSS color. Theme colors follow light and dark. */
export function ColorField({
  layer,
  field,
  inherited,
}: FieldProps & { inherited?: string }) {
  const { name, value } = field;
  const called = spokenName(name, layer);
  const themed = "tokens" in field && !!field.tokens;
  const isThemed = (text: Value | undefined) =>
    themed && isToken(text, "color");
  const [open, setOpen] = useState(false);
  const { draft, typing, isSent, start, scrub, cancel, save } = useDraft(
    layer,
    name,
  );
  const { explain, reason } = useReason();
  const id = useId();
  const property = isBorder(name) ? "border" : "background";
  /** A new color of a border leaves its width and its style alone. */
  const target =
    property === "border" && borderOf(value) ? `${name}:color` : name;
  /** A color that a class has a name for. */
  const paletteOf = (text: string) => paletteColor(field.palette, text);
  // A lone color of the theme is a border of its own, which the component draws.
  const isLine = (value: Value | undefined): value is string =>
    typeof value === "string" && /\s/.test(value);
  const written = (given: string) => {
    if (property !== "border") return given;
    const text =
      isThemed(given) && !isLine(value)
        ? given
        : typedBorder(given, value, themed);
    return themed && /\s/.test(text) ? spelled(text) : text;
  };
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
  /** What the element has where the file says nothing. */
  const usual = value === undefined && !isMixed(field) ? inherited : undefined;
  const chosen =
    property === "border" && value !== undefined
      ? borderOf(value)?.color
      : value === undefined
        ? undefined
        : String(value);
  const picked = useRef<string>(undefined);
  const commit = () => {
    if (picked.current === undefined) return;
    void save(picked.current);
    picked.current = undefined;
  };
  /**
   * Save what was typed. A value that is refused goes away together with the focus. Tells whether
   * there is nothing to correct.
   */
  const finish = (leaving: boolean) => {
    if (draft === undefined || isSent()) return true;
    const text = draft.trim();
    const isSet = value !== undefined || isMixed(field);
    const clear = !leaving && draft === "" && isSet;
    if (clear || allowed(text)) {
      void save(clear ? undefined : written(text));
      return true;
    }
    if (!text && leaving && isSet) keepsValue();
    if (text)
      explain(
        `“${text.slice(0, 40)}” is not ${themed ? "a theme color or " : ""}a CSS ${property === "border" ? `border such as 1px solid ${themed ? "line" : "red"}` : "color such as #1e90ff"}.`,
      );
    if (leaving || !text) cancel();
    return !text;
  };
  useLeaving(() => void finish(true));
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
            aria-label={`Choose ${within(called)}`}
            aria-expanded={open}
            data-empty={!sample && !(usual && draft === undefined)}
            data-inherited={(!sample && !!usual) || undefined}
            onClick={() => setOpen(!open)}
            onKeyDown={(e) => open && closePanel(e, () => setOpen(false))}
          >
            <i style={{ background: sample ?? usual }} />
          </button>
          <input
            id={id}
            aria-label={called}
            list={field.palette && `${id}-names`}
            type="text"
            maxLength={256}
            placeholder={
              isMixed(field)
                ? "Mixed"
                : (usual && readableColor(usual)) ||
                  (/color$/i.test(name) ? "Inherit" : "None")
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
              const color = allowed(text.trim()) && written(text.trim());
              typeValues(layer.id, color ? { [name]: color } : undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                enterField(e.currentTarget, finish(false));
              } else if (e.key === "Escape") {
                explain("");
                leaveField(e, typing, cancel);
              }
            }}
            onBlur={() => void finish(true)}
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
        <div
          className="color-panel"
          onKeyDown={(e) => closePanel(e, () => setOpen(false))}
        >
          {themed && (
            <ThemeColors
              called={called}
              tokens={tokensOf("color")}
              isChosen={(token) => chosen === token}
              onPreview={(token) =>
                token
                  ? previewValues(layer.id, { [target]: token })
                  : clearPreview()
              }
              onChoose={(token) =>
                void setValues(layer.id, { [target]: token })
              }
            />
          )}
          {field.palette && (
            <div
              role="group"
              className="tokens"
              aria-label={`${called} colors of the app`}
            >
              {Object.entries(field.palette).map(([color, css]) => (
                <button
                  key={color}
                  type="button"
                  className="token"
                  data-nox-focus-ring=""
                  aria-label={`${called} ${color}`}
                  aria-pressed={value === color}
                  title={color}
                  onPointerEnter={() =>
                    previewValues(layer.id, { [name]: color })
                  }
                  onPointerLeave={clearPreview}
                  onClick={() => void setValues(layer.id, { [name]: color })}
                >
                  <span className="swatch">
                    <i style={{ background: css }} />
                  </span>
                  {color}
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
              label={`Custom ${within(called)}`}
              value={channelsOf(
                paletteOf(shown) ??
                  ((property === "border" ? chosen : shown) || usual),
              )}
              onChange={(color) => {
                const color6 = hexOf(color);
                picked.current =
                  target === name && property === "border"
                    ? `1px solid ${color6}`
                    : color6;
                scrub(picked.current, picked.current, target);
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

/** The colors of the theme with their names, because many of them look alike. */
export function ThemeColors({
  called,
  tokens,
  isChosen,
  onPreview,
  onChoose,
}: {
  called: string;
  tokens: readonly string[];
  isChosen: (token: string) => boolean;
  /** Undefined when the pointer leaves. */
  onPreview: (token: string | undefined) => void;
  onChoose: (token: string) => void;
}) {
  if (!tokens.length) return null;
  return (
    <div role="group" className="tokens" aria-label={`${called} theme colors`}>
      {tokens.map((token) => (
        <button
          key={token}
          type="button"
          className="token"
          data-nox-focus-ring=""
          aria-label={`${called} ${token}`}
          aria-pressed={isChosen(token)}
          title={`${token}, ${readableColor(inScreen(token)) || "transparent"} in this theme`}
          onPointerEnter={() => onPreview(token)}
          onPointerLeave={() => onPreview(undefined)}
          onClick={() => onChoose(token)}
        >
          <span className="swatch">
            <i style={{ background: inScreen(token) }} />
          </span>
          {token}
        </button>
      ))}
    </div>
  );
}
