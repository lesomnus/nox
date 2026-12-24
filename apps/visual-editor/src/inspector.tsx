import { useRef, useState, useEffect } from "react";
import type { Property } from "../../../tooling/catalog";
import { spacing } from "../../../src/primitives/box/box";

const defaults: Record<string, string> = {
  align: "stretch",
  direction: "column",
  justify: "start",
  variant: "default",
  anchor: "top-left",
  fit: "cover",
};
type Value = NonNullable<Property["value"]>;
export type EditorActions = {
  save: (name: string, value: Value, revision: string) => void;
  preview: (name: string, value: number | null) => void;
};

export function Control({
  field,
  revision,
  save,
  preview,
}: EditorActions & { field: Property; revision: string }) {
  const { name, value, locked } = field;
  const [draft, setDraft] = useState<string | null>(null);
  const base = useRef(revision);
  const input = useRef<HTMLInputElement>(null);
  const token = field.kind === "space" && typeof value === "string";
  const [pixels, setPixels] = useState(false);
  useEffect(() => {
    setPixels(false);
  }, [revision]);
  if (locked)
    return (
      <label title={locked}>
        <span>{name}</span>
        <code>{locked}</code>
      </label>
    );
  if (field.kind === "text")
    return (
      <label>
        <span>{name}</span>
        <input
          aria-label={name}
          type="text"
          maxLength={512}
          value={draft ?? String(value ?? "")}
          onChange={(e) => {
            if (draft === null) base.current = revision;
            setDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setDraft(null);
          }}
          onBlur={() => {
            if (draft !== null) save(name, draft, base.current);
            setDraft(null);
          }}
        />
      </label>
    );
  if (field.kind === "choice")
    return (
      <label>
        <span>{name}</span>
        <select
          aria-label={name}
          value={value === undefined ? "" : String(value ?? "")}
          onChange={(e) => save(name, e.target.value, revision)}
        >
          {value === undefined && (
            <option disabled value="">
              {name === "variant" && field.options.includes("body")
                ? "body"
                : defaults[name]}
            </option>
          )}
          {field.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  if (field.kind === "boolean")
    return (
      <label>
        <span>{name}</span>
        <input
          aria-label={name}
          type="checkbox"
          checked={!!value}
          onChange={(e) => save(name, e.target.checked, revision)}
        />
      </label>
    );
  const initial = token ? spacing[value as keyof typeof spacing] * 4 : value;
  function cancel() {
    setDraft(null);
    setPixels(false);
    preview(name, null);
  }
  function commit() {
    if (draft !== null && draft !== "" && input.current?.checkValidity())
      save(name, Number(draft), base.current);
    cancel();
  }
  return (
    <div className="field">
      <span>{name}</span>
      <div className="measure">
        {token && !pixels ? (
          <button
            type="button"
            className="token"
            title="Convert to pixels"
            onClick={() => setPixels(true)}
          >
            {value} · {initial}px
          </button>
        ) : (
          <input
            ref={input}
            aria-label={name}
            type="number"
            min={field.min ?? 0}
            step={field.min === undefined ? "any" : 1}
            placeholder={
              name === "width" || name === "height"
                ? "Auto"
                : name === "columns" || name === "span" || name === "rowSpan"
                  ? "1"
                  : "0"
            }
            value={draft ?? String(initial ?? "")}
            onChange={(e) => {
              if (draft === null) base.current = revision;
              setDraft(e.target.value);
              preview(
                name,
                e.target.value && e.target.validity.valid
                  ? e.target.valueAsNumber
                  : null,
              );
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                cancel();
                requestAnimationFrame(() => input.current?.blur());
              }
            }}
            onBlur={commit}
          />
        )}
        {field.kind === "space" ? (
          <select
            aria-label={name + " unit"}
            value={token && !pixels ? String(value) : "px"}
            onChange={(e) => {
              if (e.target.value === "px") setPixels(true);
              else {
                cancel();
                save(name, e.target.value, revision);
              }
            }}
          >
            {["px", ...Object.keys(spacing)].map((unit) => (
              <option key={unit}>{unit}</option>
            ))}
          </select>
        ) : (
          field.min === undefined && <small>px</small>
        )}
      </div>
    </div>
  );
}
