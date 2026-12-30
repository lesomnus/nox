import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  Button,
  ColorPicker,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ValueMenu,
} from "@lesomnus/nox";
import {
  styleFields,
  type Layer,
  type Property,
  type WireLayer,
  type WireProperty,
} from "../../../../tooling/catalog";
import { askAbout } from "../agent/state";
import { dom, nodeOf, useMeasured } from "../canvas/dom";
import {
  clearPreview,
  clearPreviewAfter,
  cssOf,
  isToken,
  previewProps,
  tokensOf,
} from "../canvas/preview";
import { showSheet } from "../code/reveal";
import { Glyph } from "../icons";
import { problem } from "../source/value";
import { movable, useClassValuesOf, winnerIn } from "../state/class-values";
import { kebab } from "../state/give-way";
import { typedBorder } from "../state/shorthand";
import { MoveToClass } from "./new-values";
import { sectionOf, sections } from "./sections";
import { usesNox } from "../state/app";
import { partsOf, styleOf } from "../state/conditional";
import { giveClass, needsClass } from "../state/give-class";
import {
  createRule,
  canHold,
  declared,
  homeFor,
  literalClasses,
  moveDeclaration,
  reachOf,
  RELOAD_MS,
  rulesByQuery,
  setDeclarations,
  sheetNow,
  settleRule,
  useBareClasses,
  usePlainSheets,
  useSheetClasses,
  useSheetFile,
  useSheets,
  useSheetUses,
  type SheetFile,
  type SheetUses,
} from "../state/sheets";
import {
  appliesAt,
  keyOf,
  partsIn,
  queriesFor,
  queryHeading,
  queryOf,
  queryWords,
  ruleFor,
  whenOf,
  widthFor,
  winnerOver,
} from "../state/queries";
import { getState, setState, useStudio, type Value } from "../state/store";
import { channelsOf, hexOf, spelled, ThemeColors } from "./color-field";
import { goToRule } from "./conditions";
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
  if (!classes.length) return <GiveClass layer={layer} />;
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

/** Values for some widths only need a rule, and a rule needs a class. */
function GiveClass({ layer }: { layer: Layer }) {
  const source = useStudio((s) => s.source);
  const screen = useStudio((s) => s.model.file);
  const layers = useStudio((s) => s.model.layers);
  const isWanted = needsClass(layer);
  const plain = usePlainSheets(isWanted);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  if (!isWanted || !plain) return null;
  const home = homeFor({ source, file: screen, layers }, layer.id, plain);
  // Nox has values for some widths without a style sheet.
  if (!home && usesNox()) return null;
  const give = async () => {
    setBusy(true);
    const reason = await giveClass(layer, home!, plain);
    setReason(reason ?? "");
    setBusy(false);
    if (!reason) focusRule();
  };
  return (
    <section className="inspector-section" aria-label="Style sheet">
      <h3>Style sheet</h3>
      <p className="inspector-hint">
        {home
          ? "This element has no class. With one, a value can count at some widths only."
          : "This element has no class, and the screen imports no style sheet to write one in."}
      </p>
      {home ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          title={`Writes a rule in ${home.path}, with what this element says for itself`}
          onClick={give}
        >
          Give it a class in {home.path.split("/").at(-1)}
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            askAbout(
              "Give this element a class in a style sheet of this screen, with what its style says.",
            )
          }
        >
          Ask the assistant
        </Button>
      )}
      {reason && (
        <p className="field-note" role="alert">
          {reason}
        </p>
      )}
    </section>
  );
}

/** The button that made a rule goes away with it, and the keyboard goes on in the rule. */
function focusRule() {
  const until = Date.now() + 5000;
  const look = () => {
    // Somebody went on elsewhere, or the button is still there.
    if (document.activeElement !== document.body) return;
    const group = document.querySelector<HTMLElement>(".sheet-rule[data-rule]");
    if (group)
      return (
        group.querySelector<HTMLElement>("[data-declaration]") ?? group
      ).focus();
    if (Date.now() < until) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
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
          {rules.map(({ rule, query, nth }) => (
            <RuleFields
              key={rule.id}
              {...{ layer, file, rule, query, nth }}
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
export function BareClasses({ layers }: { layers: readonly Layer[] }) {
  const { names: all, sheet } = useBareClasses(layers[0]);
  // One rule is for all that are selected.
  const names = all.filter((name) =>
    layers.every((l) => literalClasses(l).includes(name)),
  );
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
          title={`Adds an empty rule to ${path}`}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void createRule(document, name)
              .then((made) => void (made && focusRule()))
              .finally(() => setBusy(false));
          }}
        >
          Create .{name} in {file}
        </Button>
      )}
      {!path && (
        <>
          <p className="inspector-hint">
            The screen has no plain style sheet to write one in.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              askAbout(
                `Write a rule for the class ${name} of this element in a style sheet of this screen.`,
              )
            }
          >
            Ask the assistant
          </Button>
        </>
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
  /** Which one it is of several that count at the same widths. */
  nth?: number;
  className: string;
  /** Nobody can edit before it is known whom that would change. */
  counting: boolean;
};
/** What people add most. The others are in the source. */
const common = [
  ...["color", "background-color", "border-radius", "padding", "gap"],
  ...["font-size", "display", "width"],
];
const forFlex = ["flex-direction", "align-items", "justify-content"];
const forGrid = ["grid-template-columns", "align-items", "justify-items"];
/** More of them would hide the values. */
const MOST_ADDED = 9;
const allNames = Object.keys(styleFields).map((key) => ({
  key,
  name: kebab(key),
}));
const ordinals = ["1st", "2nd", "3rd"];
const ordinal = (nth: number) => ordinals[nth - 1] ?? `${nth}th`;
function RuleFields(props: RuleProps) {
  const { layer, file, rule, query, nth, className, counting } = props;
  const [adding, setAdding] = useState<string>();
  const { document, path } = file;
  const name = path.split("/").at(-1);
  const isMissing = (name: string) => !rule.fields.some((f) => f.name === name);
  const instance = useStudio((s) => s.instance);
  const display = useMeasured(() => nodeOf(layer.id, instance)?.look.display);
  // Another value for some widths is mostly one for what the class says anyway.
  const usual = query ? ruleFor(file.rules, className) : undefined;
  const offered = [
    ...(usual?.fields ?? [])
      .map((f) => f.name)
      .filter((name) => allNames.some((n) => n.name === name)),
    ...(/flex/.test(display ?? "") ? forFlex : []),
    ...(/grid/.test(display ?? "") ? forGrid : []),
    ...common,
  ];
  const missing = [...new Set(offered)].filter(isMissing).slice(0, MOST_ADDED);
  const more = sections.flatMap((section) => {
    const items = allNames
      .filter(({ name }) => isMissing(name) && !missing.includes(name))
      .filter(
        ({ key }) =>
          sectionOf(layer, { name: key, ...styleFields[key as "gap"] }) ===
          section,
      )
      .map(({ name }) => ({ value: name, label: name }));
    return items.length ? [{ label: section, items }] : [];
  });
  const which = nth === undefined ? "" : `${ordinal(nth)} rule`;
  const called = [
    query ? `${rule.name} ${queryWords(query)}` : rule.name,
    ...(which ? [which] : []),
  ].join(", ");
  return (
    <div
      className="sheet-rule"
      role="group"
      tabIndex={-1}
      aria-label={called}
      data-rule={`${path} ${rule.id}`}
    >
      <p>
        <code>{rule.name}</code>
        {which && <span className="sheet-nth">{which}</span>}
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
            {...{ layer, file, rule, className, query, called, counting }}
            name={field.name}
            value={String(field.value)}
          />
        ),
      )}
      {adding && isMissing(adding) && (
        <Declaration
          key={adding}
          {...{ layer, file, rule, className, query, called, counting }}
          name={adding}
          fresh
        />
      )}
      {!rule.locked && (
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
          {more.length > 0 && (
            <ValueMenu
              className="sheet-more"
              label={`Add another property to ${called}`}
              variant="compact"
              minMenuWidth={200}
              searchable
              disabled={counting}
              value=""
              display="+ More…"
              groups={more}
              choose={setAdding}
            />
          )}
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
  file,
  rule,
  className,
  query,
  called: ruleName,
  name,
  value,
  counting,
  fresh = false,
}: {
  layer: Layer;
  file: SheetFile;
  rule: WireLayer;
  className: string;
  query?: string;
  /** What the rule is called, which tells it from the others of the class. */
  called: string;
  name: string;
  value?: string;
  counting: boolean;
  fresh?: boolean;
}) {
  const id = useId();
  const { document } = file;
  const [draft, setDraft] = useState<string>();
  const [picking, setPicking] = useState(false);
  const { explain, reason } = useReason();
  const saving = useRef<string>(undefined);
  /** What the file said when somebody began to type. */
  const base = useRef<{ value: string | undefined }>(undefined);
  const { key, spec } = declared(name)!;
  const called = `${name} of ${ruleName}`;
  const mine = (useSheetClasses(layer) ?? [])
    .filter((c) => c.path === file.path)
    .map((c) => c.name);
  /** What decides in place of this rule on a page of some width. */
  const beats = (width: number) =>
    winnerOver(file.rules, mine, rule, name, width);
  const parts = partsIn(name);
  const ownValue = layer.fields.find((f) => {
    if (f.value === undefined || f.utility) return false;
    const style = styleOf(layer, f.name);
    return !!style && parts.every((p) => partsIn(style).includes(p));
  });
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
            : spec.syntax === "border"
              ? // A lone color leaves the width and the style alone.
                spelled(typedBorder(text, value, false))
              : spelled(text)
        : text;
  };
  /** Only this element shows it at once. The others follow with the style sheet. */
  const preview = (next: Value) => {
    // Nor what another rule, or the element itself, says otherwise.
    if (!isShown || ownValue || getState().frames.some(beats)) return;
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
      clearPreviewAfter(RELOAD_MS);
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
  const where = value !== undefined && (
    <Where
      {...{ file, className, query, name, counting, called }}
      explain={explain}
    />
  );
  const notes = (
    <>
      {reason}
      <Beaten
        {...{ layer, file, rule, className, name, query, beats, ownValue }}
      />
      {query && <AtWidth query={query} />}
    </>
  );
  const onReset =
    value !== undefined && !counting && (() => void save(undefined));
  if (spec.kind === "choice")
    return (
      <>
        <Row label={name} onReset={onReset}>
          <Choices
            {...{ name, called, counting, fresh }}
            value={shown}
            options={spec.options}
            choose={(next) => {
              preview(next);
              void save(next);
            }}
          />
          {where}
        </Row>
        {notes}
      </>
    );
  return (
    <>
      <Row label={name} htmlFor={id} onReset={onReset}>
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
          {where}
        </div>
      </Row>
      {notes}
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
/** One of the values that a property has a name for, as in the other fields. */
function Choices({
  name,
  called,
  value,
  options,
  counting,
  fresh,
  choose,
}: {
  name: string;
  called: string;
  value: string;
  options: readonly string[];
  counting: boolean;
  fresh: boolean;
  choose: (value: string) => void;
}) {
  const own = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fresh) return;
    // The menu that it was chosen from has the focus until it is closed.
    const wait = requestAnimationFrame(() =>
      own.current
        ?.querySelector<HTMLElement>("[aria-haspopup=listbox]")
        ?.focus(),
    );
    return () => cancelAnimationFrame(wait);
  }, []);
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <div ref={own} className="sheet-choice" data-declaration={name}>
      <ValueMenu
        label={called}
        value={value}
        display={value || "Choose…"}
        muted={!value}
        disabled={counting}
        options={all.map((one) => ({ value: one, label: one }))}
        choose={choose}
      />
    </div>
  );
}

/** Tells what decides in place of a rule at the width of the frame, and leads there. */
function Beaten({
  layer,
  file,
  rule,
  className,
  name,
  query,
  beats,
  ownValue,
}: {
  layer: Layer;
  file: SheetFile;
  rule: WireLayer;
  className: string;
  name: string;
  query?: string;
  beats: (width: number) => WireLayer | undefined;
  /** What the element says itself. */
  ownValue?: Property;
}) {
  const width = useStudio((s) => s.frameWidth);
  const values = useClassValuesOf(layer.id);
  // That it does not apply here is said already.
  if (query && appliesAt(whenOf(query), width) === false) return null;
  if (ownValue) {
    const css = kebab(styleOf(layer, ownValue.name)!);
    return (
      <p className="sheet-width">
        The value of the element itself wins here{" "}
        {canHold(file, className) && movable(layer).includes(css) && (
          <MoveToClass layer={layer} name={css} home={{ file, className }} />
        )}
      </p>
    );
  }
  // The browser knows it, and the rules for one class alone are a guess.
  const said = values && winnerIn(values, { file, rule }, name);
  if (said === "this") return null;
  const guess = said ? undefined : beats(width);
  const at = said?.behind ?? (guess && { file, rule: guess });
  if (!at || at.rule.locked) {
    if (!said) return null;
    const { behind, selector } = said;
    return (
      <p className="sheet-width">
        Another rule wins here:{" "}
        {behind ? (
          <button
            type="button"
            className="link"
            data-nox-focus-ring=""
            title={`${behind.file.path}. Show in the Code panel`}
            onClick={() => showSheet(behind.file.document, behind.rule.line)}
          >
            {selector}
          </button>
        ) : (
          <code>{selector}</code>
        )}
        . Studio cannot edit it.
      </p>
    );
  }
  const winner = at.rule;
  const around = queryOf(at.file.rules, winner);
  const nth = rulesByQuery(at.file, winner.name.slice(1))
    .flatMap(({ rules }) => rules)
    .find(({ rule }) => rule.id === winner.id)?.nth;
  const where = [
    ...(around ? [queryWords(around)] : []),
    ...(nth ? [`${ordinal(nth)} rule`] : around ? [] : [`line ${winner.line}`]),
  ].join(", ");
  return (
    <p className="sheet-width">
      Another rule wins here:{" "}
      <button
        type="button"
        className="link"
        data-nox-focus-ring=""
        title="Go to that rule"
        onClick={() => goToRule(at, partsOf(declared(name)!.key))}
      >
        {winner.name}, {where}
      </button>
    </p>
  );
}

/** Lets a declaration count on one side of a width only, or another value be there. */
function Where({
  file,
  className,
  query,
  name,
  counting,
  called,
  explain,
}: {
  file: SheetFile;
  className: string;
  query?: string;
  name: string;
  counting: boolean;
  called: string;
  explain: (text: string) => void;
}) {
  const width = useStudio((s) => s.frameWidth);
  const all = queriesFor(file.rules, width);
  const isHere = (q: string) => !!query && keyOf(q) === keyOf(query);
  const places = [
    ...(query && !all.some(isHere) ? [query] : []),
    ...all.map((q) => (isHere(q) ? query! : q)),
  ];
  const says = (q: string | undefined) =>
    ruleFor(file.rules, className, q)?.fields.find((f) => f.name === name)
      ?.value;
  /** What somebody should know before it happens. */
  const notes = (q: string | undefined) => {
    const lost = q === query ? undefined : says(q);
    const isHidden = !!q && appliesAt(whenOf(q), width) === false;
    const words = [
      ...(lost === undefined ? [] : [`replaces ${String(lost)}`]),
      ...(isHidden ? [`not in this ${width}px frame`] : []),
    ].join(", ");
    return words && { description: words[0].toUpperCase() + words.slice(1) };
  };
  const items = [
    { value: "", label: "At every width", ...notes(undefined) },
    ...places.map((q) => ({
      ...{ value: q, label: `Only ${queryWords(q)}` },
      ...notes(q),
    })),
  ];
  const more = query
    ? []
    : places
        .filter((q) => says(q) === undefined)
        .map((q) => ({
          value: `+${q}`,
          label: `Another value ${queryWords(q)}`,
          ...notes(q),
        }));
  const choose = async (value: string) => {
    const keep = value.startsWith("+");
    const to = (keep ? value.slice(1) : value) || undefined;
    if (to === query) return;
    explain("");
    if (!canHold(file, className, to))
      return explain(
        `.${className} has a rule ${to ? queryWords(to) : "for every width"} that Studio cannot change. Edit it in the source.`,
      );
    const { document } = file;
    if (!(await moveDeclaration(document, className, name, query, to, keep)))
      return;
    // The rule can be new, and so is its field.
    requestAnimationFrame(() => {
      const now = sheetNow(document);
      const rule = now && ruleFor(now.rules, className, to);
      if (now && rule)
        goToRule({ file: now, rule }, partsOf(declared(name)!.key));
    });
  };
  return (
    <ValueMenu
      className="sheet-where"
      label={`Where the ${called} counts`}
      variant="compact"
      minMenuWidth={200}
      disabled={counting}
      value={query ?? ""}
      valueIcon={<Glyph name="frames" size={13} />}
      groups={[{ items }, ...(more.length ? [{ items: more }] : [])]}
      choose={choose}
    />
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
