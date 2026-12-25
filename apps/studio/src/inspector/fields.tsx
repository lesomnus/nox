import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Checkbox, ValueMenu, spacing } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import { startGesture } from "../canvas/gesture";
import {
  clearPreview,
  isToken,
  nearestToken,
  previewProps,
  toPixels,
} from "../canvas/preview";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { setProps, useStudio, type Value } from "../state/store";
import { attributeLine } from "../state/source";
import { fallbackOf, labelOf } from "./sections";

export type FieldProps = { layer: Layer; field: Property };

export function Row({
  label,
  htmlFor,
  onPointerDown,
  children,
}: {
  label: string;
  htmlFor?: string;
  onPointerDown?: (e: React.PointerEvent) => void;
  children: ReactNode;
}) {
  return (
    <div className="field">
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          data-scrub={!!onPointerDown}
          title={onPointerDown && "Drag to change"}
          onPointerDown={onPointerDown}
        >
          {label}
        </label>
      ) : (
        <span>{label}</span>
      )}
      <div className="field-control">{children}</div>
    </div>
  );
}

const reasons: Record<string, string> = {
  "Shared expression": "Repeated in code",
  "Spread props": "Set by spread props",
  "Duplicate attribute": "Set more than once",
};
/** A value the application computes. Show where to change it. */
export function LockedField({ layer, field }: FieldProps) {
  const reason = reasons[field.locked!];
  const line = attributeLine(layer, field.name);
  return (
    <Row label={labelOf(field.name)}>
      <button
        type="button"
        className="locked"
        data-nox-focus-ring=""
        aria-label={`${field.name} is set in code, line ${line}`}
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

/**
 * Keep what was typed until the file has been written and the screen reloaded.
 * `base` is the revision the edit started from, so typing over an external
 * change is rejected instead of overwriting it.
 */
function useDraft(layer: Layer, name: string) {
  const revision = useStudio((s) => s.model.revision);
  const [draft, setDraft] = useState<string>();
  const base = useRef(revision);
  const edits = useRef(0);
  const saving = useRef(false);
  return {
    draft,
    start(next: string) {
      if (draft === undefined || saving.current) base.current = revision;
      saving.current = false;
      edits.current++;
      setDraft(next);
    },
    cancel() {
      edits.current++;
      setDraft(undefined);
      clearPreview();
    },
    async save(value: Value) {
      if (saving.current) return;
      saving.current = true;
      const edit = edits.current;
      await setProps(layer.id, { [name]: value }, base.current);
      saving.current = false;
      // Typing may have continued while the file was being written.
      if (edits.current === edit) setDraft(undefined);
    },
  };
}

export function TextField({ layer, field }: FieldProps) {
  const { draft, start, cancel, save } = useDraft(layer, field.name);
  const id = useId();
  const cancelled = useRef(false);
  return (
    <Row label={labelOf(field.name)} htmlFor={id}>
      <input
        id={id}
        aria-label={field.name}
        type="text"
        maxLength={512}
        data-idle={draft === undefined}
        value={draft ?? String(field.value ?? "")}
        onChange={(e) => start(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            cancelled.current = true;
            cancel();
          }
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
        onBlur={() => {
          if (draft !== undefined && !cancelled.current) void save(draft);
          cancelled.current = false;
        }}
      />
    </Row>
  );
}

export function ChoiceField({ layer, field }: FieldProps) {
  if (field.kind !== "choice") return null;
  return (
    <Row label={labelOf(field.name)}>
      <ValueMenu
        label={field.name}
        value={String(field.value ?? fallbackOf(field))}
        options={field.options.map((value) => ({ value, label: value }))}
        choose={(value) => setProps(layer.id, { [field.name]: value })}
      />
    </Row>
  );
}

export function BooleanField({ layer, field }: FieldProps) {
  const id = useId();
  return (
    <Row label={labelOf(field.name)} htmlFor={id}>
      <Checkbox
        id={id}
        aria-label={field.name}
        checked={!!field.value}
        onChange={(e) =>
          void setProps(layer.id, { [field.name]: e.target.checked })
        }
      />
    </Row>
  );
}

const tokens = Object.keys(spacing);

/**
 * A number with Figma's shortcuts: arrows step by 1, Shift by 10, and the label
 * scrubs. A spacing token stays a token until a pixel value is chosen.
 */
export function NumberField({
  layer,
  field,
  prefix,
  measured,
}: FieldProps & { prefix?: string; measured?: number }) {
  const { name, value } = field;
  const min =
    field.kind === "text" ? 0 : ((field as { min?: number }).min ?? 0);
  const integer = field.kind === "number" && field.min !== undefined;
  const space = field.kind === "space";
  const token = space && isToken(value);
  const { draft, start, cancel, save } = useDraft(layer, name);
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const id = useId();
  const current = value === undefined ? "" : String(toPixels(value));
  const shown = draft ?? current;
  const parse = (text: string) => {
    const number = Number(text);
    return text.trim() !== "" &&
      Number.isFinite(number) &&
      number >= min &&
      (!integer || Number.isInteger(number))
      ? number
      : undefined;
  };
  const change = (text: string) => {
    start(text);
    const number = parse(text);
    if (number === undefined) clearPreview();
    else previewProps(layer.id, { [name]: number });
  };
  function step(direction: 1 | -1, large: boolean) {
    if (token && draft === undefined) {
      const next = tokens[tokens.indexOf(String(value)) + direction];
      if (next) void setProps(layer.id, { [name]: next });
      return;
    }
    const from = parse(shown) ?? measured ?? min;
    change(
      String(Math.max(min, Math.round(from) + direction * (large ? 10 : 1))),
    );
  }
  function scrub(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const from = parse(current) ?? Math.round(measured ?? min);
    let next: Value = from;
    startGesture(e, {
      cursor: "ew-resize",
      move: (event, dx) => {
        const number = Math.max(
          min,
          Math.round(from + dx * (event.shiftKey ? 10 : 1)),
        );
        next = token ? nearestToken(number) : number;
        start(String(toPixels(next)));
        previewProps(layer.id, { [name]: next });
      },
      end: (moved) => {
        if (moved) void save(next);
        else input.current?.select();
      },
      cancel,
    });
  }
  const auto = name === "width" || name === "height";
  const control = (
    <div className="number" data-token={token && draft === undefined}>
      {prefix && (
        <label
          htmlFor={id}
          className="number-prefix"
          title={`${labelOf(name)}. Drag to change`}
          onPointerDown={scrub}
        >
          {prefix}
        </label>
      )}
      <input
        id={id}
        ref={input}
        aria-label={name}
        type="number"
        min={min}
        step={integer ? 1 : "any"}
        placeholder={auto ? "Auto" : integer ? "1" : "0"}
        value={shown}
        data-idle={draft === undefined}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            step(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          } else if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape") {
            cancelled.current = true;
            cancel();
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (cancelled.current || draft === undefined) {
            cancelled.current = false;
            return;
          }
          const number = parse(draft);
          if (number === undefined) cancel();
          else void save(number);
        }}
      />
      {space ? (
        <ValueMenu
          label={name + " unit"}
          variant="compact"
          minMenuWidth={112}
          value={token && draft === undefined ? String(value) : "px"}
          options={[
            { value: "px", label: "px" },
            ...tokens.map((unit) => ({
              value: unit,
              label: unit,
              trailing: <small>{toPixels(unit)}</small>,
            })),
          ]}
          choose={(unit) => {
            if (unit !== "px") return setProps(layer.id, { [name]: unit });
            if (token) return setProps(layer.id, { [name]: toPixels(value) });
          }}
        />
      ) : (
        <span className="number-unit">
          {auto && shown === ""
            ? measured !== undefined && Math.round(measured)
            : !integer && "px"}
        </span>
      )}
    </div>
  );
  return prefix ? (
    control
  ) : (
    <Row label={labelOf(name)} htmlFor={id} onPointerDown={scrub}>
      {control}
    </Row>
  );
}

export function Field(props: FieldProps) {
  const { field } = props;
  if (field.locked) return <LockedField {...props} />;
  switch (field.kind) {
    case "text":
      return <TextField {...props} />;
    case "choice":
      return <ChoiceField {...props} />;
    case "boolean":
      return <BooleanField {...props} />;
    case "number":
    case "space":
      return <NumberField {...props} />;
  }
}

/** Forget a half-typed value when another element is selected. */
export function usePreviewCleanup() {
  useEffect(() => clearPreview, []);
}
