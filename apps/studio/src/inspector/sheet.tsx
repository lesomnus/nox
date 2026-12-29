import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  Button,
  ColorPicker,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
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
  createRule,
  declared,
  reachOf,
  RELOAD_MS,
  rulesByQuery,
  setDeclarations,
  settleRule,
  useBareClasses,
  useSheetClasses,
  useSheetFile,
  useSheets,
  useSheetUses,
  type SheetFile,
  type SheetUses,
} from "../state/sheets";
import {
  appliesAt,
  queryHeading,
  queryWords,
  whenOf,
  widthFor,
} from "../state/queries";
import { setState, useStudio, type Value } from "../state/store";
import { channelsOf, hexOf, spelled, ThemeColors } from "./color-field";
import { calculate } from "./math";
import {
  closePanel,
  enterField,
  keepsValue,
  leaveField,
  Row,
  useLeaving,
  useReason,
} from "./fields";

/** The rules that the classes of an element have in its CSS Modules and the CSS of the screen. */
export function StyleSheets({ layer }: { layer: Layer }) {
  const classes = useSheetClasses(layer) ?? [];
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
  const all = rulesByQuery(file, name);
  if (!all.some(({ rules }) => rules.length))
    return <NoRule name={name} document={document} path={file.path} />;
  return (
    <>
      <Uses {...{ file, name, uses }} />
      {all.map(({ query, rules }) => (
        <Fragment key={query ?? ""}>
          {query && <QueryHeading query={query} />}
          {rules.map((rule) => (
            <RuleFields
              key={rule.id}
              {...{ layer, file, rule, query }}
              className={name}
              counting={!uses}
            />
          ))}
        </Fragment>
      ))}
    </>
  );
}

/** For the classes of an element that nothing has a rule for, next to where they are typed. */
export function BareClasses({ layer }: { layer: Layer }) {
  const { names, sheet } = useBareClasses(layer);
  const { document } =
    useSheets(names.length && sheet ? [sheet] : [])[sheet ?? ""] ?? {};
  const file = useSheetFile(document);
  return names.map((name) => (
    <NoRule
      key={name}
      name={name}
      path={sheet}
      document={file && !file.broken ? document : undefined}
    />
  ));
}
/** Says that a class does nothing yet, and offers a rule for it. */
function NoRule({
  name,
  document,
  path,
}: {
  name: string;
  /** Without one there is nowhere to write it. */
  document?: string;
  path?: string;
}) {
  const [busy, setBusy] = useState(false);
  const file = path?.split("/").at(-1);
  return (
    <div className="sheet-missing" role="note">
      <p className="inspector-hint">
        No rule for <code>.{name}</code> yet.
      </p>
      {document && (
        <Button
          type="button"
          variant="outline"
          title={`Adds an empty rule at the end of ${path}`}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void createRule(document, name).finally(() => setBusy(false));
          }}
        >
          Create .{name} in {file}
        </Button>
      )}
    </div>
  );
}

/** Tells when the rules under it count. */
function QueryHeading({ query }: { query: string }) {
  const { words, code } = queryHeading(query);
  return (
    <h4 className="sheet-query" title={query}>
      {words}
      {code && <code>{code}</code>}
    </h4>
  );
}
function scrollerOf(node: HTMLElement) {
  let around = node.parentElement;
  while (around && !/auto|scroll/.test(getComputedStyle(around).overflowY))
    around = around.parentElement;
  return around;
}
/** Next to a value that the frame does not show, as it is too wide or too narrow for its rule. */
function AtWidth({ query }: { query: string }) {
  const now = useStudio((s) => s.frameWidth);
  const visit = useStudio((s) => s.visit);
  const when = whenOf(query);
  const back =
    visit?.query === query && visit.width === now ? visit.back : undefined;
  const isShown = appliesAt(when, now) !== false;
  const width = isShown ? back : widthFor(when, now);
  if (isShown && width === undefined) return null;
  const go = (button: HTMLElement) => {
    const { top } = button.getBoundingClientRect();
    setState({
      frameWidth: width,
      visit: isShown ? undefined : { query, width: width!, back: now },
    });
    // The lines of other rules come and go. It stays under the pointer for a click that returns.
    requestAnimationFrame(() => {
      const pane = scrollerOf(button);
      if (pane) pane.scrollTop += button.getBoundingClientRect().top - top;
    });
  };
  return (
    <div className="sheet-width">
      {!isShown && <span>Does not apply at this width</span>}
      {width !== undefined && (
        <button
          key="go"
          type="button"
          className="link"
          data-nox-focus-ring=""
          onClick={(e) => go(e.currentTarget)}
        >
          {isShown ? "Back to" : "Show at"} {width}px
        </button>
      )}
    </div>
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
    ? reachOf(uses, name, file).text
    : `Counting the elements that have .${name}…`;
  return text ? (
    <p className="sheet-uses" role="note">
      {text}
    </p>
  ) : null;
}
type RuleProps = {
  layer: Layer;
  file: SheetFile;
  rule: WireLayer;
  /** The media query around it. */
  query?: string;
  className: string;
  /** Nobody can edit before it is known whom that would change. */
  counting: boolean;
};
/** What people add most. The others are in the source. */
const common = [
  ...["color", "background-color", "border-radius", "padding", "gap"],
  "font-size",
];
function RuleFields(props: RuleProps) {
  const { layer, file, rule, query, className, counting } = props;
  const [adding, setAdding] = useState<string>();
  const { document, path } = file;
  const name = path.split("/").at(-1);
  const missing = common.filter((c) => !rule.fields.some((f) => f.name === c));
  const called = query ? `${rule.name} ${queryWords(query)}` : rule.name;
  return (
    <div
      className="sheet-rule"
      role="group"
      aria-label={called}
      data-rule={`${path} ${rule.id}`}
    >
      <p>
        <code>{rule.name}</code>
        <button
          type="button"
          data-nox-focus-ring=""
          aria-label={`Open ${called} in code`}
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
            // The rule says it once for all of them.
            says={!rule.locked && field.locked !== unknown}
            open={() => showSheet(document, field.line!)}
          />
        ) : (
          <Declaration
            key={field.name}
            {...{ layer, document, className, query, counting }}
            name={field.name}
            value={String(field.value)}
          />
        ),
      )}
      {adding && missing.includes(adding) && (
        <Declaration
          key={adding}
          {...{ layer, document, className, query, counting }}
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
                data-add={c}
                aria-label={`Add ${c} to ${called}`}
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

/** What Studio has no control for needs no reason. */
const unknown = "Edit it in the source";

function ReadOnly({
  field,
  reason,
  says,
  open,
}: {
  field: WireProperty;
  reason: string;
  says: boolean;
  open: () => void;
}) {
  return (
    <>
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
      {says && <p className="field-note">{reason}. Edit it in the source.</p>}
    </>
  );
}

const plainNumber = /^-?(?:\d+\.?\d*|\.\d+)$/;
const pixels = /^(-?(?:\d+\.?\d*|\.\d+))px$/;

/** One declaration, which is saved with Enter or by leaving the field. */
function Declaration({
  layer,
  document,
  className,
  query,
  name,
  value,
  counting,
  fresh = false,
}: {
  layer: Layer;
  document: string;
  className: string;
  query?: string;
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
  const called = `${name} of .${className}${query ? ` ${queryWords(query)}` : ""}`;
  // Where the rule does not count, the element would show what it never looks like.
  const isShown = useStudio(
    (s) => !query || s.frames.every((width) => appliesAt(whenOf(query), width)),
  );
  const shown = draft ?? value ?? "";
  const isColor = spec.kind === "color" && spec.syntax !== "border";
  /** The names of the theme mean nothing in CSS, so what they stand for is written. */
  const parse = (text: string): Value => {
    const result = spec.kind === "number" ? calculate(text) : undefined;
    if (result !== undefined)
      return Number(result.toFixed(spec.unit === "ratio" ? 4 : 2));
    return plainNumber.test(text) && spec.kind === "number"
      ? Number(text)
      : spec.kind === "color"
        ? isColor && hasTheme(text)
          ? cssOf(text, "color")
          : isColor
            ? text
            : spelled(text)
        : text;
  };
  /** Only this element shows it at once. The others follow with the style sheet. */
  const preview = (next: Value) => {
    if (!isShown) return;
    const field = layer.fields.find((f) =>
      [key, `style/${key}`].includes(f.name),
    );
    if (field && !field.locked && !field.utility && !problem(spec, next))
      previewProps(layer.id, { [field.name]: next });
  };
  const save = async (next: Value | undefined) => {
    const mark = String(next);
    if (saving.current === mark) return;
    // What it replaces then is a value of this field that the page may not show yet.
    const goesOn = saving.current !== undefined;
    saving.current = mark;
    setDraft(next === undefined ? undefined : mark);
    const was = draft === undefined || goesOn ? undefined : base.current;
    if (
      await setDeclarations(
        document,
        className,
        { [name]: next },
        was && { [name]: was.value },
        query,
      )
    )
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
              aria-label={`Choose ${called}`}
              onClick={() => setPicking(!picking)}
              onKeyDown={(e) =>
                picking && closePanel(e, () => setPicking(false))
              }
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
            aria-label={called}
            data-declaration={name}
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
      {query && <AtWidth query={query} />}
      {picking && (
        <div
          className="color-panel"
          onKeyDown={(e) => closePanel(e, () => setPicking(false))}
          onPointerUp={() => void finish(false)}
          onKeyUp={() => void finish(false)}
          onLostPointerCapture={() => void finish(false)}
        >
          <ThemeColors
            called={called}
            tokens={tokensOf("color").filter(hasTheme)}
            isChosen={(token) => value === cssOf(token, "color")}
            onPreview={(token) =>
              token ? preview(cssOf(token, "color")) : clearPreview()
            }
            onChoose={(token) => void save(cssOf(token, "color"))}
          />
          <ColorPicker
            label={`Custom ${called}`}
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
/** Asked once for a rule, before the canvas changes one that other elements have as well. */
export function SheetDialog() {
  const open = useStudio((s) => s.dialog === "sheet");
  const rule = useStudio((s) => s.rule);
  const button = useRef<HTMLButtonElement>(null);
  // Another dialog or another screen takes its place without an answer.
  useEffect(() => {
    if (open) return () => settleRule(false);
  }, [open]);
  return (
    <Dialog
      open={open}
      onClose={() => settleRule(false)}
      initialFocus={button}
      className="shared-dialog"
    >
      <DialogHeader>
        <DialogTitle>{rule?.title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <p>{rule?.text}</p>
        <p>Studio asks this once until the page is loaded again.</p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={() => settleRule(false)}>
          Cancel
        </Button>
        <Button
          ref={button}
          type="button"
          variant="solid"
          onClick={() => settleRule(true)}
        >
          {rule?.yes}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
/** Whether it is a color of the theme, which this screen has. */
const hasTheme = (name: string) =>
  isToken(name, "color") &&
  !!dom.link?.mirror?.snapshot.tokens[cssOf(name, "color")];
/** A variable of the theme as the screen resolves it. */
const onScreen = (css: string) => dom.link?.mirror?.snapshot.tokens[css] ?? css;
