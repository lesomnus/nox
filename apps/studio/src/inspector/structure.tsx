import { useId, useState } from "react";
import { ActionMenu, Button, ValueMenu } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import type {
  Layer,
  NodeCommand,
  Part,
  PropField,
  Property,
  Scalar,
  Value,
  Variant,
} from "../../../../tooling/catalog";
import { isRestName } from "../../../../tooling/catalog/fields";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { valid } from "../source/value";
import { attributeLine } from "../state/source";
import {
  membersOf,
  partName,
  partOf,
  splitName,
  variantOf,
} from "../state/parts";
import { nameOfLayer, runChoice, setProps } from "../state/store";
import { Field, LockedField, Row, type FieldProps } from "./fields";
import { isNox, labelOf, spokenName, spokenWithin, within } from "./sections";

/** What something new begins with, or nothing if only code can give all it needs. */
export function starter(spec: PropField): Value | undefined {
  if (spec.default !== undefined) return spec.default as Value;
  switch (spec.kind) {
    case "text":
      return "";
    case "choice":
      return spec.options[0];
    case "boolean":
      return false;
    case "number":
    case "space": {
      const { allowed, limits, min } = spec;
      return (
        allowed?.[0] ?? Math.max(limits?.min ?? min ?? 0, min ?? -Infinity)
      );
    }
    case "list":
      return [] as Value;
    case "object": {
      if (!spec.variants) return needed(spec);
      for (const variant of spec.variants.cases) {
        const value = needed(variant, [], {
          [spec.variants.by]: variant.value,
        });
        if (value !== undefined) return value;
      }
      return;
    }
    default:
      return;
  }
}

/** The members that an object cannot do without. It keeps those of `parts` that fit. */
function needed(
  { fields, partial }: Pick<Variant, "fields" | "partial">,
  parts: readonly Part[] = [],
  given: Readonly<Record<string, Scalar>> = {},
): Value | undefined {
  if (partial) return;
  const members = Object.entries(fields)
    .filter(([, field]) => field.required)
    .map(([name, field]) => {
      if (Object.hasOwn(given, name)) return [name, given[name]] as const;
      const old = parts.find((p) => p.name === name)?.value;
      const kept = old !== undefined && valid(field, old);
      return [name, kept ? old : starter(field)] as const;
    });
  return members.some(([, value]) => value === undefined)
    ? undefined
    : (Object.fromEntries(members) as Value);
}

type ListEdit =
  | { op: "insert"; value: Value }
  | { op: "remove"; index: number }
  | { op: "move"; index: number; to: number };
/** Lists change item by item, so that everything else in them stays as it is written. */
function edit(layer: Layer, given: string, change: ListEdit) {
  const { name, path } = splitName(given);
  const what = labelOf(given, layer).toLowerCase();
  const done = { insert: "Add to", remove: "Remove from", move: "Reorder" };
  return runChoice(
    {
      type: "list",
      id: layer.id,
      name,
      ...change,
      ...(path.length && { path }),
    } as NodeCommand,
    { summary: `${done[change.op]} ${what} of ${nameOfLayer(layer)}` },
  );
}

/** What tells an item of a list from the others: its first text. */
const titleOf = (field: Property): string =>
  field.value !== undefined
    ? String(field.value)
    : String(
        field.parts?.find((p) => typeof p.value === "string" && p.value)
          ?.value ?? "",
      );

/** The members of an object, those it has and those it could have. */
function Members({ layer, field }: FieldProps) {
  if (field.kind !== "object") return null;
  const parts = field.parts ?? [];
  const fields = membersOf(field, parts);
  const known = Object.keys(fields);
  const by = field.variants?.by;
  const own = known.filter(
    (name) => name !== by && parts.some((p) => p.name === name),
  );
  const unset = known.filter(
    (name) =>
      name !== by && !own.includes(name) && starter(fields[name]) !== undefined,
  );
  const { rest } = field;
  const others = parts.filter(
    (p) => p.name === undefined || (p.name !== by && !known.includes(p.name)),
  );
  return (
    <>
      {by !== undefined && <VariantField layer={layer} field={field} />}
      {own.map((name) => {
        const inner = partOf(layer, partName(field.name, name));
        return inner && <Field key={name} layer={layer} field={inner} />;
      })}
      {others.map((part, i) => (
        <LockedField
          key={i}
          layer={layer}
          field={
            {
              kind: "text",
              name: part.name ?? "code",
              locked: part.locked ?? "code",
              line: part.line ?? field.line,
            } as Property
          }
        />
      ))}
      {unset.length > 0 && (
        <ActionMenu
          label={`Add to ${spokenWithin(field.name, layer)}`}
          triggerClassName="structure-add"
          triggerContent={
            <>
              <AddIcon size={12} /> Add property
            </>
          }
          items={unset.map((name) => ({
            label: labelOf(partName(field.name, name), layer),
            run: () =>
              void setProps(layer.id, {
                [partName(field.name, name)]: starter(fields[name]),
              }),
          }))}
        />
      )}
      {rest && (
        <OwnName
          label={`Another name in ${spokenWithin(field.name, layer)}`}
          emoji={isNox(layer)}
          taken={parts.map((p) => p.name)}
          add={(name) =>
            void setProps(layer.id, {
              [partName(field.name, name)]: starter(rest),
            })
          }
        />
      )}
    </>
  );
}

/** Where any name can be, such as that of another emoji, one can be typed. */
function OwnName({
  label,
  emoji,
  taken,
  add,
}: {
  label: string;
  /** What the names of Nox are for. Those of the app can mean anything. */
  emoji: boolean;
  taken: readonly (string | undefined)[];
  add: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const id = useId();
  return (
    <form
      className="structure-own"
      onSubmit={(e) => {
        e.preventDefault();
        const own = name.trim();
        if (!own) return;
        if (taken.includes(own)) return setProblem(`${own} is there already.`);
        if (!isRestName(own))
          return setProblem(
            emoji
              ? "Type an emoji, or a short name without spaces."
              : "Type a name of up to 32 characters, without spaces and slashes.",
          );
        setName("");
        add(own);
      }}
    >
      <input
        aria-label={label}
        aria-invalid={!!problem || undefined}
        aria-describedby={problem ? id : undefined}
        placeholder={emoji ? "Another emoji or name" : "Another name"}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setProblem("");
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !name) return;
          e.stopPropagation();
          setName("");
          setProblem("");
        }}
      />
      <Button type="submit" disabled={!name.trim()}>
        Add
      </Button>
      {problem && (
        <p className="field-note" id={id} role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

const hasCode = (part: Part): boolean =>
  part.locked !== undefined || !!part.parts?.some(hasCode);
/** Which of several objects it is. Another one has other members, so all of it is written anew. */
function VariantField({ layer, field }: FieldProps) {
  if (field.kind !== "object" || !field.variants) return null;
  const { parts = [], variants } = field;
  const { by, cases } = variants;
  const name = partName(field.name, by);
  const own = variantOf(field, parts);
  const isFixed = parts.some(hasCode);
  const options = cases.flatMap((variant) => {
    const value = needed(variant, parts, { [by]: variant.value });
    // An editor cannot make up what the others need.
    return variant === own || (value !== undefined && !isFixed)
      ? [
          {
            value: String(variant.value),
            label: String(variant.value),
            object: value,
          },
        ]
      : [];
  });
  return (
    <Row label={labelOf(name, layer)}>
      <ValueMenu
        label={spokenName(name, layer)}
        value={own ? String(own.value) : ""}
        display={own ? undefined : "Unknown"}
        options={options.map(({ value, label }) => ({ value, label }))}
        choose={(value) => {
          if (value === String(own?.value)) return;
          const chosen = options.find((o) => o.value === value);
          if (chosen?.object !== undefined)
            void setProps(layer.id, { [field.name]: chosen.object });
        }}
      />
    </Row>
  );
}

function Remove({ layer, field }: FieldProps) {
  return (
    <Button
      type="button"
      className="icon-button"
      aria-label={`Remove ${spokenWithin(field.name, layer)}`}
      title="Remove the property"
      onClick={() => void setProps(layer.id, { [field.name]: undefined })}
    >
      <CloseIcon size={12} />
    </Button>
  );
}

/** An object that the file holds as a literal. */
export function ObjectField({ layer, field }: FieldProps) {
  if (field.kind !== "object") return null;
  const label = labelOf(field.name, layer);
  if (!field.parts) {
    const first = starter(field);
    return (
      <Row label={label}>
        {first === undefined ? (
          <NeedsCode layer={layer} field={field} />
        ) : (
          <button
            type="button"
            className="slot-value"
            data-empty=""
            data-nox-focus-ring=""
            aria-label={`Set ${spokenWithin(field.name, layer)}`}
            onClick={() => void setProps(layer.id, { [field.name]: first })}
          >
            <AddIcon size={12} />
            <span>Set…</span>
          </button>
        )}
      </Row>
    );
  }
  return (
    <div className="structure" role="group" aria-label={label}>
      <header>
        <span title={field.description}>{label}</span>
        {!field.required && <Remove layer={layer} field={field} />}
      </header>
      <Members layer={layer} field={field} />
    </div>
  );
}

/** An array of values or of objects. */
export function ListField({ layer, field }: FieldProps) {
  const [closed, setClosed] = useState<readonly number[]>([]);
  if (field.kind !== "list") return null;
  const { name, parts = [], item } = field;
  const label = labelOf(name, layer);
  const spoken = spokenName(name, layer);
  const first = starter(item);
  const move = (index: number, to: number) =>
    edit(layer, name, { op: "move", index, to });
  return (
    <div className="structure" role="group" aria-label={label}>
      <header>
        <span title={field.description}>{label}</span>
        <small>{parts.length || "Empty"}</small>
        {field.parts && !field.required && (
          <Remove layer={layer} field={field} />
        )}
        <Button
          type="button"
          className="icon-button"
          aria-label={`Add to ${within(spoken)}`}
          disabled={first === undefined}
          title={
            first === undefined
              ? "An item needs something that only code can give."
              : "Add an item"
          }
          onClick={() =>
            void edit(layer, name, { op: "insert", value: first! })
          }
        >
          <AddIcon />
        </Button>
      </header>
      {parts.map((part, index) => {
        const inner = partOf(layer, partName(name, index));
        if (!inner) return null;
        const words = `${spoken} item ${index + 1}`;
        const structured = !inner.locked && !!inner.parts;
        const open = structured && !closed.includes(index);
        return (
          <div
            className="structure-item"
            role="group"
            aria-label={words}
            key={index}
          >
            <div className="structure-line">
              {structured ? (
                <button
                  type="button"
                  className="structure-title"
                  data-open={open}
                  data-nox-focus-ring=""
                  aria-expanded={open}
                  aria-label={`${words}, properties`}
                  onClick={() =>
                    setClosed(
                      open
                        ? [...closed, index]
                        : closed.filter((i) => i !== index),
                    )
                  }
                >
                  <Glyph name="chevron" size={12} />
                  <span>{titleOf(inner) || `Item ${index + 1}`}</span>
                </button>
              ) : (
                <div className="structure-value">
                  <Field layer={layer} field={inner} />
                </div>
              )}
              <Button
                type="button"
                className="icon-button"
                aria-label={`Move ${within(words)} up`}
                title="Move up"
                disabled={!index}
                onClick={() => void move(index, index - 1)}
              >
                <Glyph name="up" size={12} />
              </Button>
              <Button
                type="button"
                className="icon-button"
                aria-label={`Move ${within(words)} down`}
                title="Move down"
                disabled={index === parts.length - 1}
                onClick={() => void move(index, index + 1)}
              >
                <Glyph name="down" size={12} />
              </Button>
              <Button
                type="button"
                className="icon-button"
                aria-label={`Remove ${within(words)}`}
                title={part.locked ? "Set in code" : "Remove"}
                disabled={part.locked !== undefined}
                onClick={() => void edit(layer, name, { op: "remove", index })}
              >
                <CloseIcon size={12} />
              </Button>
            </div>
            {open &&
              (inner.kind === "object" ? (
                <Members layer={layer} field={inner} />
              ) : (
                <ListField layer={layer} field={inner} />
              ))}
          </div>
        );
      })}
    </div>
  );
}

function NeedsCode({ layer }: FieldProps) {
  return (
    <button
      type="button"
      className="locked"
      data-nox-focus-ring=""
      title="It needs a function or another value that only code can give."
      onClick={() => showCode(layer.line)}
    >
      <Glyph name="lock" size={12} />
      <span>Needs code</span>
      <small>line {layer.line}</small>
    </button>
  );
}

/** A function. Studio only shows where it is. */
export function FunctionField({ layer, field }: FieldProps) {
  const line = field.locked
    ? (field.line ?? attributeLine(layer, field.name))
    : layer.line;
  const spoken = spokenName(field.name, layer);
  return (
    <Row label={labelOf(field.name, layer)}>
      <button
        type="button"
        className="locked"
        data-nox-focus-ring=""
        data-unset={!field.locked || undefined}
        aria-label={
          field.locked
            ? `${spoken} is handled in code, line ${line}`
            : `${spoken} is not handled, open line ${line}`
        }
        title={field.locked || "Only code can handle it. Open the source."}
        onClick={() => showCode(line)}
      >
        <Glyph name="lock" size={12} />
        <span>{field.locked ? "Handled in code" : "Not handled"}</span>
        <small>line {line}</small>
      </button>
    </Row>
  );
}
