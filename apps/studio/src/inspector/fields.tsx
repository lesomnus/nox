import {
  createContext,
  memo,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  Checkbox,
  Icon,
  SegmentedControl,
  ValueMenu,
  type IconProps,
} from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import type { Layer, Property } from "../../../../tooling/catalog";
import { nodeOf, rectOf } from "../canvas/dom";
import { focusCanvas } from "../canvas/focus";
import { startGesture } from "../canvas/gesture";
import {
  clearPreview,
  isToken,
  measure,
  nearestToken,
  toPixels,
  tokensOf,
} from "../canvas/preview";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { outside, problem, valid } from "../source/value";
import {
  consentTo,
  getState,
  idsOf,
  isLocked,
  cancelChoice,
  holderOf,
  isWaiting,
  notify,
  setEach,
  useStudio,
  whenFree,
  type PropsDrag,
  type Value,
} from "../state/store";
import {
  dragValues,
  originOf,
  setValues,
  typeValues,
} from "../state/class-values";
import { queryWords } from "../state/queries";
import { wordsOf } from "../state/shorthand";
import { attributeLine } from "../state/source";
import { ContentField } from "./content";
import { ClassesField, hasClasses } from "./classes";
import { ColorField } from "./color-field";
import { Conditions, isPart } from "./conditions";
import { calculate } from "./math";
import { BreakpointsField, TracksField } from "./responsive";
import { isMixed } from "./merge";
import { isNox, labelOf, spokenName } from "./sections";
import { SlotField, UseElement } from "./slot-field";
import { FunctionField, ListField, ObjectField } from "./structure";

export type FieldProps = { layer: Layer; field: Property };

type Shown = FieldProps & {
  prefix?: string;
  measured?: number | "mixed";
  /** What the element looks like where the property is not set, for the placeholder. */
  inherited?: string;
};
/**
 * Whether a field has to be drawn again. A drag gives its layer a new object for each position,
 * and the other properties keep theirs.
 */
const sameField = (a: Shown, b: Shown) =>
  a.field === b.field &&
  a.measured === b.measured &&
  a.prefix === b.prefix &&
  a.inherited === b.inherited &&
  a.layer.id === b.layer.id &&
  a.layer.name === b.layer.name &&
  // What a new rule begins with depends on the other properties.
  (a.field.kind !== "breakpoints" || a.layer === b.layer) &&
  // The lines of a value that code decides.
  (!a.field.locked ||
    (a.layer.line === b.layer.line && a.layer.opening === b.layer.opening));

/** What the types of the app say about a property, for the row that shows it. */
const About = createContext<
  Pick<Property, "description" | "deprecated"> & {
    /** It is saved once somebody else is done with the file. */
    waiting?: { on: string; cancel: () => void };
    /** The rule that says it, and that a change goes to. */
    from?: { name: string; title: string };
  }
>({});

export function Row({
  label,
  htmlFor,
  onPointerDown,
  onReset,
  children,
}: {
  label: string;
  htmlFor?: string;
  onPointerDown?: (e: React.PointerEvent) => void;
  /** Offered when the property is set and the component can do without it. */
  onReset?: (() => void) | false;
  children: ReactNode;
}) {
  const { description, deprecated, waiting, from } = useContext(About);
  const [helps, setHelps] = useState(false);
  const helpId = useId();
  const row = (
    <div
      className="field"
      data-deprecated={!!deprecated || undefined}
      data-waiting={waiting || undefined}
    >
      <div className="field-label">
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            data-scrub={!!onPointerDown}
            title={description ?? (onPointerDown && "Drag to change")}
            onPointerDown={onPointerDown}
          >
            {label}
          </label>
        ) : (
          <span title={description}>{label}</span>
        )}
        {from && (
          <i
            className="field-from"
            role="img"
            aria-label={`From ${from.name}`}
            title={from.title}
          />
        )}
        {(description || deprecated) && (
          <button
            type="button"
            className="field-help"
            data-nox-focus-ring=""
            aria-label={`About ${label}`}
            aria-expanded={helps}
            aria-controls={helpId}
            onClick={() => setHelps(!helps)}
          >
            ?
          </button>
        )}
        {onReset && (
          <button
            type="button"
            data-nox-focus-ring=""
            aria-label={`Reset ${label}`}
            title="Remove the property and use the default"
            onClick={onReset}
          >
            <CloseIcon size={10} />
          </button>
        )}
      </div>
      <div className="field-control">{children}</div>
      {waiting && (
        <p className="field-waits" title="It is saved once the file is free.">
          <span>Waiting for {waiting.on}…</span>
          {/* Not a button element, which would be disabled with the fields around it. */}
          <span
            role="button"
            tabIndex={0}
            data-nox-focus-ring=""
            aria-label={`Cancel the change of ${label}`}
            onClick={waiting.cancel}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.stopPropagation();
              waiting.cancel();
            }}
          >
            Cancel
          </span>
        </p>
      )}
    </div>
  );
  if (!description && !deprecated) return row;
  return (
    <>
      {row}
      <div id={helpId} className="field-about" hidden={!helps && !deprecated}>
        {deprecated && (
          <p>
            <strong>Deprecated.</strong> {deprecated === true ? "" : deprecated}
          </p>
        )}
        {helps && description && <p>{description}</p>}
      </div>
    </>
  );
}
export const reset = (layer: Layer, field: Property) =>
  (field.value !== undefined || isMixed(field)) &&
  !(field as { inherited?: true }).inherited &&
  !field.locked &&
  !field.required &&
  field.name !== "content" &&
  (() => void setValues(layer.id, { [field.name]: undefined }));

const reasons: Record<string, string> = {
  "Shared expression": "Repeated in code",
  "Shared component": "Part of a shared component",
  "Spread props": "Set by spread props",
  "Duplicate attribute": "Set more than once",
};
/** A value the application computes. Show where to change it. */
export function LockedField({ layer, field }: FieldProps) {
  const reason = reasons[field.locked!];
  const line = field.line ?? attributeLine(layer, field.name);
  if (field.unlock)
    return (
      <Row label={labelOf(field.name, layer)}>
        <button
          type="button"
          className="locked"
          data-shared=""
          data-nox-focus-ring=""
          aria-label={`${spokenName(field.name, layer)} is shared, edit it everywhere`}
          title={`${reason ?? field.locked}. Click to edit it everywhere.`}
          onClick={() => void consentTo(idsOf(layer.id))}
        >
          <Glyph name="repeat" size={12} />
          <span>
            {field.value === undefined ? "Default" : String(field.value)}
          </span>
        </button>
      </Row>
    );
  return (
    <Row label={labelOf(field.name, layer)}>
      <button
        type="button"
        className="locked"
        data-nox-focus-ring=""
        aria-label={`${spokenName(field.name, layer)} is set in code, line ${line}`}
        title={`Set in code: ${reason ?? field.locked}. Open line ${line}.`}
        onClick={() => showCode(line)}
      >
        <Glyph name="lock" size={12} />
        {reason ? <span>{reason}</span> : <code>{field.locked}</code>}
        <small>line {line}</small>
      </button>
    </Row>
  );
}

/** Says why a typed value was not taken. Also in the status bar, in case the field goes away. */
export function useReason() {
  const [reason, setReason] = useState("");
  return {
    explain(text: string) {
      setReason(text);
      if (text) notify(text);
    },
    reason: reason && (
      <p className="field-reason" role="alert">
        {reason}
      </p>
    ),
  };
}

/** What the rule of a class says for a field, or for the whole that it is a part of. */
function declaredNow(layer: Layer, name: string) {
  const [base] = name.split(":");
  const field = layer.fields.find((f) => f.name === base);
  return field && originOf(field)?.raw;
}

/**
 * Keep what was typed until the file has been written and the screen reloaded.
 * `base` is the revision the edit started from. If somebody changed the same
 * layer since, the edit is rejected instead of overwriting that.
 */
export function useDraft(layer: Layer, name: string) {
  const revisionNow = () => getState().model.revision;
  const [draft, setDraft] = useState<string>();
  // Otherwise undo is for the file, also while a value is being saved.
  const [typing, setTyping] = useState(false);
  /** The layer as it was when somebody started to type. */
  const base = useRef<{ id: string; revision: string; was?: string }>({
    id: layer.id,
    revision: revisionNow(),
  });
  const edits = useRef(0);
  /** Which of them was saved last, or waits for that. */
  const sent = useRef(-1);
  const saving = useRef(false);
  const drag = useRef<PropsDrag>(undefined);
  return {
    draft,
    /** Whether the draft was sent, so that leaving the field has nothing to add. */
    isSent: () => draft !== undefined && sent.current === edits.current,
    /** Whether the text is being typed, and not just shown until it is saved. */
    typing,
    /**
     * Show one of many values, such as while scrubbing. `save` or `cancel` ends it. `part` names
     * what changes, if that is not all of the property.
     */
    scrub(shown: string, value: Value, part = name) {
      setTyping(false);
      edits.current++;
      setDraft(shown);
      drag.current ??= dragValues(layer.id);
      drag.current.update({ [part]: value });
    },
    start(next: string) {
      if (draft === undefined || saving.current)
        base.current = {
          ...{ id: layer.id, revision: revisionNow() },
          was: declaredNow(layer, name),
        };
      saving.current = false;
      edits.current++;
      setTyping(true);
      setDraft(next);
    },
    cancel() {
      setTyping(false);
      edits.current++;
      setDraft(undefined);
      clearPreview();
      drag.current?.cancel();
      drag.current = undefined;
    },
    async save(value: Value | undefined) {
      const edit = edits.current;
      if (sent.current === edit) return;
      sent.current = edit;
      const scrubbed = drag.current;
      drag.current = undefined;
      const {
        id,
        revision: at,
        was,
      } = draft === undefined
        ? { id: layer.id, revision: revisionNow(), was: undefined }
        : base.current;
      const wanted = () => edits.current === edit;
      const write = () => {
        saving.current = true;
        setTyping(false);
        return setValues(id, { [name]: value }, at, was);
      };
      // Until somebody else is done with the file, it can still be changed or taken back.
      await (scrubbed?.commit() ?? whenFree(write, wanted));
      // Typing may have continued while the file was being written.
      if (!wanted()) return;
      saving.current = false;
      setDraft(undefined);
    },
  };
}

/**
 * Saves what was typed when the field goes away without losing the focus first, for example
 * because somebody else changed or removed the layer. The edit then goes through or says why not.
 */
export function useLeaving(finish: () => void) {
  const latest = useRef(finish);
  useLayoutEffect(() => {
    latest.current = finish;
  });
  useEffect(() => () => latest.current(), []);
}

/**
 * Properties that nobody can change while somebody else has the file. The field that has the focus
 * stays as it is, because a disabled one would lose it, and the next keys would be shortcuts.
 */
export function Editable({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const closed = useStudio((s) => s.heldLong);
  const [inside, setInside] = useState(false);
  return (
    <fieldset
      className={className}
      disabled={closed && !inside}
      data-locked={closed || undefined}
      onFocus={(e) => {
        // Cancelling what waits opens nothing.
        if (!e.target.closest(".field-waits")) setInside(true);
      }}
      onBlur={(e) => {
        // The window can lose the focus as well, and the field gets it back with it.
        if (document.activeElement !== e.target) setInside(false);
      }}
    >
      {children}
    </fieldset>
  );
}

/**
 * Escape first takes back what was typed. Without anything to take back it leaves the field, and
 * the next one is about the selection.
 */
export function leaveField(
  e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  typing: boolean,
  cancel: () => void,
) {
  const input = e.currentTarget;
  if (!typing) return input.blur();
  // Selected before the next key, which would otherwise replace what was typed after this one.
  flushSync(cancel);
  // Selecting takes the focus, and somebody may be in another field already.
  if (document.activeElement === input) input.select();
}

/** Esc in what a button of a field opened closes only that, and goes back to the button. */
export function closePanel(e: React.KeyboardEvent, close: () => void) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  e.preventDefault();
  const panel = e.currentTarget;
  // What was picked is saved when the focus leaves.
  if (panel instanceof HTMLButtonElement) panel.focus();
  else
    panel.previousElementSibling
      ?.querySelector<HTMLElement>("[aria-expanded=true]")
      ?.focus();
  close();
}

/**
 * Enter saves and gives the keyboard back to the canvas, as in Figma. What was refused stays to be
 * corrected, and what waits for somebody else can still be taken back with Escape.
 */
export function enterField(
  input: HTMLInputElement | HTMLTextAreaElement,
  done: boolean,
) {
  if (done && !isLocked(getState())) focusCanvas();
  else input.select();
}
/**
 * Leaving an empty field changes nothing, because nobody can tell whether that was meant. Enter
 * says so, and the × next to the label.
 */
export const keepsValue = () =>
  notify("An empty field keeps its value. Press Enter in it to clear it.");

export function TextField({ layer, field, inherited }: Shown) {
  const { draft, typing, isSent, start, cancel, save } = useDraft(
    layer,
    field.name,
  );
  const id = useId();
  const finish = (leaving: boolean) => {
    if (draft === undefined || isSent()) return;
    if (!leaving || draft.trim()) return void save(draft);
    if (field.value) keepsValue();
    cancel();
  };
  useLeaving(() => finish(true));
  return (
    <Row
      label={labelOf(field.name, layer)}
      htmlFor={id}
      onReset={reset(layer, field)}
    >
      <input
        id={id}
        aria-label={spokenName(field.name, layer)}
        type="text"
        maxLength={512}
        placeholder={
          isMixed(field) ? "Mixed" : inherited || usualOf(field, "None")
        }
        data-idle={!typing}
        value={draft ?? String(field.value ?? "")}
        onChange={(e) => start(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (e.nativeEvent.isComposing) return;
            finish(false);
            enterField(e.currentTarget, true);
          } else if (e.key === "Escape") leaveField(e, typing, cancel);
        }}
        onBlur={() => finish(true)}
      />
      {field.slot && !isMixed(field) && (
        <UseElement layer={layer} field={field} />
      )}
    </Row>
  );
}

const IN_CODE = "Set in code";
/** What a field shows without a value. */
const usualOf = ({ default: usual, coded }: Shown["field"], none: string) =>
  usual !== undefined ? String(usual) : coded ? IN_CODE : none;

export function ChoiceField({ layer, field, inherited }: Shown) {
  if (field.kind !== "choice") return null;
  const value = field.value ?? field.default;
  const mixed = isMixed(field);
  const own = mixed ? "" : String(value ?? "");
  const icons = isNox(layer) && layer.name === "Icon" && field.name === "name";
  const options = field.options.includes(own)
    ? field.options
    : [...(own ? [own] : []), ...field.options];
  return (
    <Row label={labelOf(field.name, layer)} onReset={reset(layer, field)}>
      <ValueMenu
        label={spokenName(field.name, layer)}
        value={own}
        display={
          mixed
            ? "Mixed"
            : own
              ? undefined
              : inherited || usualOf(field, "Auto")
        }
        muted={field.value === undefined}
        searchable={icons}
        options={options.map((value) => ({
          value,
          label: value,
          icon: icons ? (
            <Icon name={value as IconProps["name"]} size={14} />
          ) : undefined,
        }))}
        choose={(value) => setValues(layer.id, { [field.name]: value })}
      />
    </Row>
  );
}

/** One of a few numbers. */
function AllowedField({ layer, field }: FieldProps) {
  if (field.kind !== "number" && field.kind !== "space") return null;
  const value = field.value ?? field.default;
  const mixed = isMixed(field);
  const own = mixed || value === undefined ? "" : String(value);
  const numbers = (field.allowed ?? []).map(String);
  const options = [...numbers, ...(field.keywords ?? [])];
  return (
    <Row label={labelOf(field.name, layer)} onReset={reset(layer, field)}>
      <ValueMenu
        label={spokenName(field.name, layer)}
        value={own}
        display={mixed ? "Mixed" : own || usualOf(field, "Auto")}
        muted={field.value === undefined}
        options={options.map((value) => ({ value, label: value }))}
        choose={(value) =>
          setValues(layer.id, {
            [field.name]: numbers.includes(value) ? Number(value) : value,
          })
        }
      />
    </Row>
  );
}

export function BooleanField({ layer, field }: FieldProps) {
  const id = useId();
  const isCoded = !!field.coded && !isMixed(field) && field.value === undefined;
  return (
    <Row
      label={labelOf(field.name, layer)}
      htmlFor={id}
      onReset={reset(layer, field)}
    >
      <Checkbox
        id={id}
        aria-label={spokenName(field.name, layer)}
        checked={!isMixed(field) && !!(field.value ?? field.default)}
        indeterminate={isMixed(field) || isCoded}
        onChange={(e) =>
          void setValues(layer.id, { [field.name]: e.target.checked })
        }
      />
      {isCoded && <span className="field-coded">{IN_CODE}</span>}
    </Row>
  );
}

function sizeNow(id: string, name: string) {
  const { instance, selection } = getState();
  const node = nodeOf(id, selection.length > 1 ? 0 : instance);
  if (!node) return 0;
  const { width, height } = rectOf(node);
  return Math.round(name === "height" ? height : width);
}
const sizing = [
  { value: "fixed", label: "Fixed", icon: <Glyph name="fixed" size={14} /> },
  { value: "hug", label: "Hug", icon: <Glyph name="hug" size={14} /> },
  { value: "fill", label: "Fill", icon: <Glyph name="fill" size={14} /> },
];

/** Stays as it is while a size is dragged. */
const Sizing = memo(function Sizing({
  id,
  name,
  called,
  value,
}: {
  id: string;
  name: string;
  called: string;
  value: string;
}) {
  return (
    <SegmentedControl
      label={`${called} sizing`}
      size="compact"
      iconOnly
      value={value}
      options={sizing}
      onChange={(next) =>
        // Every element keeps the size it has now.
        void setEach(
          idsOf(id).map((id) => [
            id,
            { [name]: next === "fixed" ? sizeNow(id, name) : next },
          ]),
        )
      }
    />
  );
});

/**
 * A number with Figma's shortcuts: arrows step by 1, Shift by 10, and the label
 * scrubs. It also takes the tokens, keywords and CSS that the property allows.
 * A token stays a token until a pixel value is chosen. Clearing it and
 * pressing Enter restores the default.
 */
export const NumberField = memo(function NumberField({
  layer,
  field,
  prefix,
  measured: size,
  inherited,
}: Shown) {
  const measured = size === "mixed" ? undefined : size;
  const { name, value, tokens } = field;
  const least = "min" in field ? field.min : undefined;
  const limits = "limits" in field ? field.limits : undefined;
  const min = Math.max(
    field.signed ? -Infinity : (least ?? 0),
    limits?.min ?? -Infinity,
  );
  const max = limits?.max ?? Infinity;
  const integer = least !== undefined;
  const ratio = field.unit === "ratio";
  // People say 50%, and the file says 0.5.
  const percent = isOpacity(name);
  const small = percent
    ? 0.01
    : ratio && !integer && name !== "wheelSmoothing"
      ? 0.1
      : 1;
  const inPercent = (text: string) =>
    percent && text !== "" && Number.isFinite(Number(text))
      ? String(Number((Number(text) * 100).toFixed(2)))
      : text;
  const names = tokensOf(tokens);
  const token = isToken(value, tokens);
  const sized = !!field.keywords?.includes("fill");
  const keyword =
    field.keywords?.length && field.keywords.includes(String(value));
  const {
    draft,
    typing,
    isSent,
    start,
    scrub: drag,
    cancel,
    save,
  } = useDraft(layer, name);
  const { explain, reason } = useReason();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const pixels = measure(value, tokens);
  const current =
    value === undefined || keyword
      ? ""
      : token && pixels !== undefined
        ? String(pixels)
        : inPercent(String(value));
  const shown = draft ?? current;
  const parse = (text: string): Value | undefined => {
    const typed = percent ? text.trim().replace(/\s*%$/, "") : text.trim();
    const amount = percent ? (calculate(typed) ?? Number(typed || NaN)) : NaN;
    const result = percent
      ? Number.isFinite(amount)
        ? amount / 100
        : undefined
      : calculate(typed);
    if (result !== undefined) {
      const tidied = integer
        ? Math.round(result)
        : Number(result.toFixed(ratio ? 4 : 2));
      return valid(field, tidied) && !outside(field, tidied)
        ? tidied
        : undefined;
    }
    const number = Number(typed);
    const next = typed !== "" && Number.isFinite(number) ? number : typed;
    return typed !== "" && valid(field, next) && !outside(field, next)
      ? next
      : undefined;
  };
  /** Why `parse` refuses a text. */
  const objection = (text: string) => {
    const typed = text.trim();
    const number = calculate(typed) ?? Number(typed);
    if (percent) return "Opacity goes from 0 to 100.";
    const limit = outside(field, number);
    if (limit) return limit;
    if (Number.isFinite(number))
      return number < min
        ? min > 0
          ? `${labelOf(name, layer)} has to be at least ${min}.`
          : `${labelOf(name, layer)} cannot be negative.`
        : `${labelOf(name, layer)} has to be a whole number.`;
    const kinds = [
      "a number",
      ...(field.keywords ?? []),
      ...(names.length ? [`a token (${names.join(", ")})`] : []),
      ...(field.css ? ["a CSS value such as 50%"] : []),
      ...(field.fractions ? ["shares such as 2fr 3fr"] : []),
    ];
    const last = kinds.pop();
    const list = kinds.length ? `${kinds.join(", ")} or ${last}` : last;
    return `“${typed.slice(0, 40)}” is not ${list}.`;
  };
  const fallback = isToken(field.default, tokens)
    ? toPixels(field.default as string, tokens)
    : field.default;
  const origin = () => {
    const parsed = parse(shown);
    if (typeof parsed === "number") return parsed;
    // The grey value, if that is a number.
    const usual = inherited ? Number(inherited) : NaN;
    return (
      pixels ??
      measured ??
      (!Number.isNaN(usual) ? (percent ? usual / 100 : usual) : undefined) ??
      (typeof fallback === "number" ? fallback : integer ? 1 : 0)
    );
  };
  /** A step from a number. One that was only measured becomes a round one. */
  const moved = (from: number, by: number) => {
    const isMeasured =
      typeof parse(shown) !== "number" &&
      pixels === undefined &&
      measured !== undefined;
    const steps = (number: number) => Math.round(number / small) * small;
    const next = integer || isMeasured ? steps(from + by) : from + steps(by);
    return Math.min(max, Math.max(min, next));
  };
  const tidy = (number: number) => Number(number.toFixed(2));
  const change = (text: string) => {
    start(text);
    explain("");
    const next = parse(text);
    typeValues(layer.id, next === undefined ? undefined : { [name]: next });
  };
  /**
   * Save what was typed. A value that is refused goes away together with the focus. Tells whether
   * there is nothing to correct.
   */
  function finish(leaving: boolean) {
    if (draft === undefined || isSent()) return true;
    const next = parse(draft);
    const isSet = value !== undefined || mixed;
    const clear = !leaving && draft === "" && isSet && !field.required;
    const refused = next !== undefined && problem(field, next);
    if (!refused && (next !== undefined || clear)) {
      void save(next);
      return true;
    }
    const typed = !!draft.trim();
    if (typed) explain(refused ? refused.message : objection(draft));
    else if (leaving && isSet && !field.required) keepsValue();
    if (leaving || !typed) cancel();
    return !typed;
  }
  useLeaving(() => finish(true));
  // Of several lengths, each one changes by as much, and what is not in pixels stays.
  const words =
    typeof value === "string" && field.kind !== "text" ? wordsOf(shown) : [];
  const shifted = (by: number) =>
    words
      .map((word) => {
        const [, digits] = /^(-?[\d.]+)(?:px)?$/.exec(word) ?? [];
        const number = Number(digits ?? NaN);
        if (Number.isNaN(number) || (number && !word.endsWith("px")))
          return word;
        const next = tidy(Math.max(min, number + by));
        return next ? `${next}px` : "0";
      })
      .join(" ");
  function step(direction: 1 | -1, large: boolean) {
    if (token && draft === undefined) {
      const next = names[names.indexOf(String(value)) + direction];
      if (next) void setValues(layer.id, { [name]: next });
      return;
    }
    if (words.length > 1)
      return change(shifted(direction * small * (large ? 10 : 1)));
    change(
      inPercent(
        String(tidy(moved(origin(), direction * small * (large ? 10 : 1)))),
      ),
    );
  }
  function scrub(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const from = origin();
    let next: Value = from;
    startGesture(e, {
      cursor: "ew-resize",
      move: (event, dx) => {
        const by = dx * small * (event.shiftKey ? 10 : 1);
        if (words.length > 1) {
          next = shifted(Math.round(by));
          return drag(next, next);
        }
        const number = tidy(moved(from, integer ? dx / 8 : by));
        next = token ? nearestToken(number, tokens!) : number;
        drag(inPercent(String(token ? toPixels(next, tokens) : next)), next);
      },
      end: (moved) => {
        if (moved) void save(next);
        else input.current?.select();
      },
      cancel,
    });
  }
  const mixed = isMixed(field);
  const placeholder =
    mixed || size === "mixed"
      ? "Mixed"
      : keyword
        ? String(Math.round(measured ?? 0))
        : fallback !== undefined
          ? String(fallback)
          : field.coded
            ? IN_CODE
            : inherited
              ? inherited
              : measured !== undefined
                ? String(Math.round(measured))
                : (field.kind === "space" && name !== "basis") ||
                    name === "radius"
                  ? "0"
                  : /^(min|max)[WH]/.test(name)
                    ? "None"
                    : "Auto";
  const plain = draft === undefined && !token;
  const control = (
    <div className="number" data-token={token && draft === undefined}>
      {prefix && (
        <label
          htmlFor={id}
          className="number-prefix"
          title={`${field.description ?? labelOf(name, layer)}. Drag to change`}
          onPointerDown={scrub}
        >
          {prefix}
        </label>
      )}
      <input
        id={id}
        ref={input}
        aria-label={spokenName(name, layer)}
        role="spinbutton"
        type="text"
        inputMode="decimal"
        aria-valuenow={pixels}
        aria-valuetext={shown || undefined}
        aria-invalid={
          (draft !== undefined &&
            draft.trim() !== "" &&
            parse(draft) === undefined) ||
          undefined
        }
        placeholder={placeholder}
        value={shown}
        data-idle={!typing}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            step(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          } else if (e.key === "Enter") {
            // What is refused stays, to be corrected or taken back with Escape.
            enterField(e.currentTarget, finish(false));
          } else if (e.key === "Escape") {
            explain("");
            leaveField(e, typing, cancel);
          }
        }}
        onBlur={() => finish(true)}
      />
      {tokens && names.length > 0 ? (
        <ValueMenu
          label={`${spokenName(name, layer)} unit`}
          variant="compact"
          minMenuWidth={112}
          value={token && draft === undefined ? String(value) : "px"}
          display={
            mixed && draft === undefined
              ? "–"
              : plain && typeof value === "string"
                ? "css"
                : undefined
          }
          options={[
            { value: "px", label: "px" },
            ...names.map((unit) => ({
              value: unit,
              label: unit,
              trailing: <small>{describeToken(unit, tokens)}</small>,
            })),
          ]}
          choose={(unit) => {
            if (unit !== "px") return setValues(layer.id, { [name]: unit });
            if (typeof value === "string" && pixels !== undefined)
              return setValues(layer.id, { [name]: pixels });
          }}
        />
      ) : (
        !sized && (
          <span className="number-unit">
            {percent
              ? "%"
              : field.unit === "px" && typeof parse(shown || "0") === "number"
                ? "px"
                : ""}
          </span>
        )
      )}
    </div>
  );
  if (prefix)
    return (
      <div>
        {control}
        {reason}
      </div>
    );
  return (
    <>
      <Row
        label={labelOf(name, layer)}
        htmlFor={id}
        onPointerDown={scrub}
        onReset={reset(layer, field)}
      >
        {control}
        {sized && (
          <Sizing
            id={layer.id}
            name={name}
            called={spokenName(name, layer)}
            value={
              mixed
                ? ""
                : value === undefined
                  ? "auto"
                  : keyword
                    ? String(value)
                    : "fixed"
            }
          />
        )}
      </Row>
      {field.tracks && !mixed && typeof (value ?? 1) === "number" && (
        <button
          type="button"
          className="split"
          data-nox-focus-ring=""
          onClick={() =>
            void setValues(layer.id, {
              [name]: Array.from({ length: Number(value ?? 1) }, () => "1fr"),
            })
          }
        >
          Set each size
        </button>
      )}
      {reason}
    </>
  );
}, sameField);
const isOpacity = (name: string) => /(^|\/)opacity$/.test(name);
const describeToken = (name: string, kind: Property["tokens"]) => {
  const px = toPixels(name, kind);
  return px > 999 ? "" : px;
};

export const Field = memo(function Field(props: Omit<Shown, "prefix">) {
  const { layer, field } = props;
  const { description, deprecated } = field;
  const on = useStudio((s) =>
    isWaiting(s, layer.id, field.name)
      ? (holderOf(s)?.label ?? "the file")
      : undefined,
  );
  const origin = originOf(field);
  const about = useMemo(
    () => ({
      description,
      deprecated,
      from: origin && {
        name: `.${origin.className}`,
        title: `.${origin.className} says it${origin.query ? ` ${queryWords(origin.query)}` : ""}, in ${origin.file.path}. A change goes there.`,
      },
      waiting:
        on === undefined
          ? undefined
          : { on, cancel: () => cancelChoice(layer.id, field.name) },
    }),
    [description, deprecated, on, layer.id, field.name, origin],
  );
  const fields = useMemo(() => [field], [field]);
  return (
    <About value={about}>
      <Control {...props} />
      {/* A part of a value shares the line of the whole one. */}
      {!isPart(field) && <Conditions layer={layer} fields={fields} />}
    </About>
  );
}, sameField);
function Control(props: Omit<Shown, "prefix">) {
  const { field } = props;
  if (field.kind === "function") return <FunctionField {...props} />;
  if (field.locked) return <LockedField {...props} />;
  if (field.kind === "slot" || field.filled) return <SlotField {...props} />;
  if (field.kind === "breakpoints") return <BreakpointsField {...props} />;
  if (field.kind === "object") return <ObjectField {...props} />;
  if (field.kind === "list") return <ListField {...props} />;
  if (field.parts) return <TracksField {...props} />;
  if (hasClasses(props)) return <ClassesField {...props} />;
  if (field.name === "content") return <ContentField {...props} />;
  switch (field.kind) {
    case "text":
      return <TextField {...props} />;
    case "choice":
      return <ChoiceField {...props} />;
    case "boolean":
      return <BooleanField {...props} />;
    case "color":
      return <ColorField {...props} />;
    case "number":
    case "space":
      return field.allowed ? (
        <AllowedField {...props} />
      ) : (
        <NumberField {...props} />
      );
  }
}

/** Forget a half-typed value when another element is selected. */
export function usePreviewCleanup() {
  useEffect(() => clearPreview, []);
}
