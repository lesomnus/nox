import { useId, useRef, useState, useEffect } from "react";
import type { Property } from "../../../../tooling/catalog";
import {
  Button,
  Checkbox,
  FormField,
  Text,
  ValueMenu,
  spacing,
} from "@lesomnus/nox";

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
  const id = useId();
  const label = name[0].toUpperCase() + name.slice(1);
  const row = { label, className: "studio-field" };
  if (locked)
    return (
      <FormField {...row} title={locked}>
        <Text as="code" variant="muted" truncate>
          {locked}
        </Text>
      </FormField>
    );
  if (field.kind === "text")
    return (
      <FormField {...row} htmlFor={id}>
        <input
          id={id}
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
      </FormField>
    );
  if (field.kind === "choice") {
    const fallback =
      name === "variant" && field.options.includes("body")
        ? "body"
        : defaults[name];
    return (
      <FormField {...row}>
        <ValueMenu
          label={name}
          value={String(value ?? fallback ?? "")}
          options={field.options.map((value) => ({ value, label: value }))}
          choose={(next) => save(name, next, revision)}
        />
      </FormField>
    );
  }
  if (field.kind === "boolean")
    return (
      <FormField {...row} htmlFor={id}>
        <Checkbox
          id={id}
          aria-label={name}
          checked={!!value}
          onChange={(e) => save(name, e.target.checked, revision)}
        />
      </FormField>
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
    <FormField
      {...row}
      htmlFor={id}
      className={"studio-field " + (field.kind === "space" ? "unit-field" : "")}
    >
      {token && !pixels ? (
        <Button
          id={id}
          type="button"
          className="token"
          title="Convert to pixels"
          onClick={() => setPixels(true)}
        >
          {initial}px
        </Button>
      ) : (
        <input
          id={id}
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
        <ValueMenu
          label={name + " unit"}
          variant="compact"
          minMenuWidth={84}
          value={token && !pixels ? String(value) : "px"}
          options={["px", ...Object.keys(spacing)].map((unit) => ({
            value: unit,
            label: unit,
          }))}
          choose={(unit) => {
            if (unit === "px") setPixels(true);
            else {
              cancel();
              save(name, unit, revision);
            }
          }}
        />
      ) : (
        field.min === undefined && (
          <Text as="small" variant="muted" className="px">
            px
          </Text>
        )
      )}
    </FormField>
  );
}
