import { useId, useRef, useState } from "react";
import { ColorPicker } from "@lesomnus/nox";
import type {
  Layer,
  WireLayer,
  WireProperty,
} from "../../../../tooling/catalog";
import { dom } from "../canvas/dom";
import {
  clearPreview,
  cssOf,
  isToken,
  previewProps,
  tokensOf,
} from "../canvas/preview";
import { showSheet } from "../code/reveal";
import { Glyph } from "../icons";
import { problem } from "../source/value";
import {
  declared,
  setDeclaration,
  useSheetClasses,
  useSheetFile,
  useSheets,
  useSheetUses,
  type SheetFile,
  type SheetUses,
} from "../state/sheets";
import type { Value } from "../state/store";
import { channelsOf, hexOf, spelled, ThemeColors } from "./color-field";
import {
  enterField,
  keepsValue,
  leaveField,
  Row,
  useLeaving,
  useReason,
} from "./fields";

/** The rules that the classes of an element have in its CSS Modules. */
export function StyleSheets({ layer }: { layer: Layer }) {
  const classes = useSheetClasses(layer);
  const paths = [...new Set(classes.map((c) => c.path))];
  const opened = useSheets(paths);
  if (!classes.length) return null;
  return (
    <section className="inspector-section" aria-label="Style sheet">
      <h3>Style sheet</h3>
      {classes.map(({ path, name }) => {
        const { document, reason } = opened[path] ?? {};
        return document ? (
          <ClassRules
            key={`${path} ${name}`}
            layer={layer}
            document={document}
            name={name}
          />
        ) : (
          reason && (
            <p key={`${path} ${name}`} className="inspector-hint">
              .{name} is in {path}. {reason}
            </p>
          )
        );
      })}
    </section>
  );
}

/** Whether the selector of a rule is about a class. */
const mentions = (rule: WireLayer, name: string) =>
  new RegExp(`\\.${name.replace(/[$]/g, "\\$&")}(?![\\w-])`).test(rule.name);

function ClassRules({
  layer,
  document,
  name,
}: {
  layer: Layer;
  document: string;
  name: string;
}) {
  const file = useSheetFile(document);
  return file ? <Rules {...{ layer, file, name }} /> : null;
}
function Rules({
  layer,
  file,
  name,
}: {
  layer: Layer;
  file: SheetFile;
  name: string;
}) {
  const { document } = file;
  const uses = useSheetUses(file.path);
  if (file.broken)
    return (
      <p className="inspector-hint">
        {file.path} has a syntax error on{" "}
        <button
          type="button"
          className="link"
          data-nox-focus-ring=""
          onClick={() => showSheet(document, file.brokenLine ?? 1)}
        >
          line {file.brokenLine}
        </button>
        . Fix it to see its rules.
      </p>
    );
  const own = file.rules.filter((rule) => mentions(rule, name));
  // What is nested in a rule of the class counts for it as well, such as `&:hover`.
  const rules = file.rules.filter((rule, i) => {
    if (own.includes(rule)) return true;
    const parent = file.rules
      .slice(0, i)
      .reverse()
      .find((r) => r.depth < rule.depth);
    return !!parent && own.includes(parent) && rule.name.includes("&");
  });
  if (!rules.length)
    return (
      <p className="inspector-hint">
        {file.path} has no rule for .{name}.
      </p>
    );
  return (
    <>
      <Uses {...{ file, name, uses }} />
      {rules.map((rule) => (
        <RuleFields
          key={rule.id}
          {...{ layer, file, rule }}
          className={name}
          counting={!uses}
        />
      ))}
    </>
  );
}

/** Says who else changes with the class, before somebody edits it. */
function Uses({
  file,
  name,
  uses,
}: {
  file: SheetFile;
  name: string;
  uses: SheetUses | undefined;
}) {
  const text = uses
    ? usesText(uses, name, file)
    : `Counting the elements that have .${name}…`;
  return text ? (
    <p className="sheet-uses" role="note">
      {text}
    </p>
  ) : null;
}
export function usesText(uses: SheetUses, name: string, file: SheetFile) {
  const places = Object.hasOwn(uses.classes, name) ? uses.classes[name] : [];
  const count = places.reduce((sum, p) => sum + p.count, 0);
  const files = places.length > 1 ? ` in ${places.length} files` : "";
  const composed = file.rules.filter((r) =>
    r.fields.some(
      (f) =>
        f.name === "composes" &&
        !/\sfrom\s/.test(String(f.value)) &&
        String(f.value).split(/\s+/).includes(name),
    ),
  );
  return [
    count > 1 &&
      `.${name} is used by ${count} elements${files}. A change applies to all of them.`,
    composed.length > 0 &&
      `${composed.map((r) => r.name).join(", ")} ${composed.length > 1 ? "take" : "takes"} it over as well.`,
    uses.dynamic.length > 0 &&
      `Code in ${uses.dynamic.join(", ")} chooses classes, so other elements can have it too.`,
  ]
    .filter(Boolean)
    .join(" ");
}

type RuleProps = {
  layer: Layer;
  file: SheetFile;
  rule: WireLayer;
  className: string;
  /** Nobody can edit before it is known whom that would change. */
  counting: boolean;
};
/** What people add most. The others are in the source. */
const common = [
  ...["color", "background-color", "border-radius", "padding", "gap"],
  "font-size",
];
function RuleFields({ layer, file, rule, className, counting }: RuleProps) {
  const [adding, setAdding] = useState<string>();
  const { document, path } = file;
  const name = path.split("/").at(-1);
  const missing = common.filter((c) => !rule.fields.some((f) => f.name === c));
  return (
    <div className="sheet-rule" role="group" aria-label={rule.name}>
      <p>
        <code>{rule.name}</code>
        <button
          type="button"
          data-nox-focus-ring=""
          aria-label={`Open ${rule.name} in code`}
          title={`${path}. Show in the Code panel`}
          onClick={() => showSheet(document, rule.line)}
        >
          {name}:{rule.line}
        </button>
      </p>
      {rule.locked && (
        <p className="inspector-hint">
          <Glyph name="lock" size={12} /> {rule.locked}. Edit it in the source.
        </p>
      )}
      {rule.fields.map((field, i) =>
        rule.locked || field.locked ? (
          <ReadOnly
            key={`${field.name} ${i}`}
            field={field}
            reason={rule.locked ?? field.locked!}
            open={() => showSheet(document, field.line!)}
          />
        ) : (
          <Declaration
            key={field.name}
            {...{ layer, document, className, counting }}
            name={field.name}
            value={String(field.value)}
          />
        ),
      )}
      {adding && missing.includes(adding) && (
        <Declaration
          key={adding}
          {...{ layer, document, className, counting }}
          name={adding}
          fresh
        />
      )}
      {!rule.locked && missing.length > 0 && (
        <div className="sheet-add">
          {missing
            .filter((c) => c !== adding)
            .map((c) => (
              <button
                key={c}
                type="button"
                data-nox-focus-ring=""
                disabled={counting}
                aria-label={`Add ${c} to ${rule.name}`}
                onClick={() => setAdding(c)}
              >
                + {c}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function ReadOnly({
  field,
  reason,
  open,
}: {
  field: WireProperty;
  reason: string;
  open: () => void;
}) {
  return (
    <Row label={field.name}>
      <button
        type="button"
        className="locked"
        data-nox-focus-ring=""
        title={`${reason}. Open line ${field.line}.`}
        aria-label={`${field.name} ${field.value}. ${reason}`}
        onClick={open}
      >
        <Glyph name="lock" size={12} />
        <code>{field.value}</code>
      </button>
    </Row>
  );
}

const plainNumber = /^-?(?:\d+\.?\d*|\.\d+)$/;
const pixels = /^(-?(?:\d+\.?\d*|\.\d+))px$/;
/** How long the screen takes to load the style sheet that was saved. */
const RELOAD_MS = 400;

/** One declaration, which is saved with Enter or by leaving the field. */
function Declaration({
  layer,
  document,
  className,
  name,
  value,
  counting,
  fresh = false,
}: {
  layer: Layer;
  document: string;
  className: string;
  name: string;
  value?: string;
  counting: boolean;
  fresh?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const [picking, setPicking] = useState(false);
  const { explain, reason } = useReason();
  const saving = useRef<string>(undefined);
  /** What the file said when somebody began to type. */
  const base = useRef<{ value: string | undefined }>(undefined);
  const { key, spec } = declared(name);
  const shown = draft ?? value ?? "";
  const isColor = spec.kind === "color" && spec.syntax !== "border";
  /** The names of the theme mean nothing in CSS, so what they stand for is written. */
  const parse = (text: string): Value =>
    plainNumber.test(text) && spec.kind === "number"
      ? Number(text)
      : spec.kind === "color"
        ? isColor && hasTheme(text)
          ? cssOf(text, "color")
          : isColor
            ? text
            : spelled(text)
        : text;
  /** Only this element shows it at once. The others follow with the style sheet. */
  const preview = (next: Value) => {
    const field = layer.fields.find((f) =>
      [key, `style/${key}`].includes(f.name),
    );
    if (field && !field.locked && !field.utility && !problem(spec, next))
      previewProps(layer.id, { [field.name]: next });
  };
  const save = async (next: Value | undefined) => {
    const mark = String(next);
    if (saving.current === mark) return;
    saving.current = mark;
    setDraft(next === undefined ? undefined : mark);
    const was = draft === undefined ? undefined : base.current;
    if (await setDeclaration(document, className, name, next, was))
      setTimeout(clearPreview, RELOAD_MS);
    else clearPreview();
    if (saving.current !== mark) return;
    saving.current = undefined;
    setDraft(undefined);
  };
  const cancel = () => {
    setDraft(undefined);
    explain("");
    clearPreview();
  };
  /** Tells whether there is nothing to correct. */
  const finish = (leaving: boolean) => {
    if (draft === undefined || saving.current !== undefined) return true;
    const text = draft.trim();
    const clear = !text && draft === "" && !leaving && value !== undefined;
    if (!text && leaving && value !== undefined) keepsValue();
    if (text === (value ?? "") || (!text && !clear)) {
      cancel();
      return true;
    }
    const next = clear ? undefined : parse(text);
    const wrong = next === undefined ? undefined : problem(spec, next);
    if (!wrong) {
      explain("");
      void save(next);
      return true;
    }
    explain(wrong.message);
    if (leaving) {
      setDraft(undefined);
      clearPreview();
    }
    return false;
  };
  useLeaving(() => void finish(true));
  const type = (text: string) => {
    if (draft === undefined || saving.current !== undefined)
      base.current = { value };
    saving.current = undefined;
    setDraft(text);
  };
  const nudge = (by: number) => {
    const text = shown.trim();
    const [, digits] = pixels.exec(text) ?? [];
    if (digits === undefined && !(plainNumber.test(text) && spec.unit)) return;
    const next = Number((Number(digits ?? text) + by).toFixed(3));
    if (problem(spec, next)) return;
    type(next ? `${next}px` : "0");
    preview(next);
  };
  return (
    <>
      <Row
        label={name}
        htmlFor={id}
        onReset={
          value !== undefined && !counting && (() => void save(undefined))
        }
      >
        <div className={isColor ? "number color" : "number"}>
          {isColor && (
            <button
              type="button"
              className="swatch"
              data-nox-focus-ring=""
              disabled={counting}
              data-empty={!shown}
              aria-expanded={picking}
              aria-label={`Choose ${name} of .${className}`}
              onClick={() => setPicking(!picking)}
            >
              <i style={{ background: onScreen(String(parse(shown))) }} />
            </button>
          )}
          <input
            id={id}
            type="text"
            autoFocus={fresh}
            autoComplete="off"
            spellCheck={false}
            maxLength={256}
            readOnly={counting}
            aria-busy={counting || undefined}
            // Undo is for the file then.
            data-idle={draft === undefined}
            aria-label={`${name} of .${className}`}
            value={shown}
            onChange={(e) => {
              type(e.target.value);
              preview(parse(e.target.value.trim()));
            }}
            onBlur={() => void finish(true)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") enterField(e.currentTarget, finish(false));
              else if (e.key === "Escape")
                leaveField(e, draft !== undefined, cancel);
              else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
              }
            }}
          />
        </div>
      </Row>
      {reason}
      {picking && (
        <div
          className="color-panel"
          onPointerUp={() => void finish(false)}
          onKeyUp={() => void finish(false)}
          onLostPointerCapture={() => void finish(false)}
        >
          <ThemeColors
            called={`${name} of .${className}`}
            tokens={tokensOf("color").filter(hasTheme)}
            isChosen={(token) => value === cssOf(token, "color")}
            onPreview={(token) =>
              token ? preview(cssOf(token, "color")) : clearPreview()
            }
            onChoose={(token) => void save(cssOf(token, "color"))}
          />
          <ColorPicker
            label={`Custom ${name} of .${className}`}
            value={channelsOf(onScreen(String(parse(shown))) || undefined)}
            onChange={(color) => {
              const next = hexOf(color);
              type(next);
              preview(next);
            }}
          />
        </div>
      )}
    </>
  );
}
/** Whether it is a color of the theme, which this screen has. */
const hasTheme = (name: string) =>
  isToken(name, "color") &&
  !!dom.link?.mirror?.snapshot.tokens[cssOf(name, "color")];
/** A variable of the theme as the screen resolves it. */
const onScreen = (css: string) => dom.link?.mirror?.snapshot.tokens[css] ?? css;
