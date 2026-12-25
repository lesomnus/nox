import { useState } from "react";
import { ActionMenu, Button } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import type {
  NodeCommand,
  PropField,
  Property,
  Value,
} from "../../../../tooling/catalog";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { attributeLine } from "../state/source";
import { partName, partOf, splitName } from "../state/parts";
import { run, setProps } from "../state/store";
import { Field, LockedField, Row, type FieldProps } from "./fields";
import { labelOf, spokenName } from "./sections";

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
      if (spec.partial) return;
      const members = Object.entries(spec.fields)
        .filter(([, field]) => field.required)
        .map(([name, field]) => [name, starter(field)] as const);
      return members.some(([, value]) => value === undefined)
        ? undefined
        : (Object.fromEntries(members) as Value);
    }
    default:
      return;
  }
}

type ListEdit =
  | { op: "insert"; value: Value }
  | { op: "remove"; index: number }
  | { op: "move"; index: number; to: number };
/** Lists change item by item, so that everything else in them stays as it is written. */
function edit(id: string, given: string, change: ListEdit) {
  const { name, path } = splitName(given);
  const what = labelOf(given).toLowerCase();
  const done = { insert: "Add to", remove: "Remove from", move: "Reorder" };
  return run(
    {
      type: "list",
      id,
      name,
      ...change,
      ...(path.length && { path }),
    } as NodeCommand,
    { summary: `${done[change.op]} ${what}` },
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
  const known = Object.keys(field.fields);
  const own = known.filter((name) => parts.some((p) => p.name === name));
  const unset = known.filter(
    (name) => !own.includes(name) && starter(field.fields[name]) !== undefined,
  );
  const others = parts.filter(
    (p) => p.name === undefined || !known.includes(p.name),
  );
  return (
    <>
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
          label={`Add to ${spokenName(field.name)}`}
          triggerClassName="structure-add"
          triggerContent={
            <>
              <AddIcon size={12} /> Add property
            </>
          }
          items={unset.map((name) => ({
            label: labelOf(name),
            run: () =>
              void setProps(layer.id, {
                [partName(field.name, name)]: starter(field.fields[name]),
              }),
          }))}
        />
      )}
    </>
  );
}

function Remove({ layer, field }: FieldProps) {
  return (
    <Button
      type="button"
      className="icon-button"
      aria-label={`Remove ${spokenName(field.name)}`}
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
  const label = labelOf(field.name);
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
            aria-label={`Set ${spokenName(field.name)}`}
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
  const label = labelOf(name);
  const spoken = spokenName(name);
  const first = starter(item);
  const move = (index: number, to: number) =>
    edit(layer.id, name, { op: "move", index, to });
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
          aria-label={`Add to ${spoken}`}
          disabled={first === undefined}
          title={
            first === undefined
              ? "An item needs something that only code can give."
              : "Add an item"
          }
          onClick={() =>
            void edit(layer.id, name, { op: "insert", value: first! })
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
                aria-label={`Move ${words} up`}
                title="Move up"
                disabled={!index}
                onClick={() => void move(index, index - 1)}
              >
                <Glyph name="up" size={12} />
              </Button>
              <Button
                type="button"
                className="icon-button"
                aria-label={`Move ${words} down`}
                title="Move down"
                disabled={index === parts.length - 1}
                onClick={() => void move(index, index + 1)}
              >
                <Glyph name="down" size={12} />
              </Button>
              <Button
                type="button"
                className="icon-button"
                aria-label={`Remove ${words}`}
                title={part.locked ? "Set in code" : "Remove"}
                disabled={part.locked !== undefined}
                onClick={() =>
                  void edit(layer.id, name, { op: "remove", index })
                }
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
  const spoken = spokenName(field.name);
  return (
    <Row label={labelOf(field.name)}>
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
