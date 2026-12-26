import { useEffect, useRef, useState } from "react";
import { ActionMenu, Button, SegmentedControl } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import type { Layer, NodeCommand, Property } from "../../../../tooling/catalog";
import { nodesOf } from "../canvas/dom";
import type { FrameNode } from "../canvas/mirror";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import {
  breakBetween,
  matching,
  partName,
  partOf,
  responsiveFields,
  rulesOf,
  splitName,
  type Rule,
} from "../state/parts";
import {
  runChoice,
  setProps,
  setState,
  useStudio,
  type Value,
} from "../state/store";
import {
  Field,
  LockedField,
  NumberField,
  Row,
  type FieldProps,
} from "./fields";
import { labelOf } from "./sections";

const rulesIn = (layer: Layer) =>
  layer.fields.find((f) => f.kind === "breakpoints");
/** What a rule compares with: the width inside padding and border. */
export function contentWidth({ box, look }: FrameNode) {
  const { border, padding } = look;
  return box.width - border.left - border.right - padding.left - padding.right;
}

/** Choose whether edits are for every width or only for the one of this frame. */
export function AppliesTo({ layer }: { layer: Layer }) {
  const below = useStudio((s) => s.below);
  const frames = useStudio((s) => s.frames);
  const frame = useStudio((s) => s.frame);
  const instance = useStudio((s) => s.instance);
  const field = rulesIn(layer);
  const widthIn = (index: number) => {
    const nodes = nodesOf(layer.id, index);
    const node = nodes[instance] ?? nodes[0];
    return node && contentWidth(node);
  };
  const own = widthIn(frame);
  if (!field || field.locked || own === undefined) return null;
  const rules = matching(rulesOf(layer), own);
  const widths = new Set(rules.map((r) => r.width!));
  if (below !== undefined) widths.add(below);
  // The closest wider frame that looks the same so far.
  const wider = frames
    .map((_, index) => widthIn(index))
    .filter((w): w is number => w !== undefined && w > own + 1)
    .sort((a, b) => a - b)
    .find((w) => ![...widths].some((limit) => limit <= w));
  const next = wider && breakBetween(own, wider);
  if (next) widths.add(next);
  if (!widths.size) return null;
  return (
    <section className="inspector-section applies" aria-label="Applies to">
      <h3>Layout edits apply to</h3>
      <SegmentedControl
        label="Layout edits apply to"
        size="compact"
        value={below === undefined ? "all" : String(below)}
        options={[
          { value: "all", label: "All widths" },
          ...[...widths]
            .sort((a, b) => b - a)
            .map((width) => ({
              value: String(width),
              label: `Below ${width}`,
            })),
        ]}
        onChange={(value) =>
          setState({ below: value === "all" ? undefined : Number(value) })
        }
      />
      {below !== undefined && (
        <p className="inspector-hint">
          {Object.keys(responsiveFields(field))
            .slice(0, 3)
            .map((name) => labelOf(name, layer))
            .join(", ")}{" "}
          and the like change only while this layer is narrower than {below} px.
          Everything else changes for every width.
        </p>
      )}
    </section>
  );
}

/** What a property that a rule does not have yet begins with. */
function firstValue(layer: Layer, name: string, spec: Property): Value {
  const now = layer.fields.find((f) => f.name === name);
  if (now?.value !== undefined && !now.locked) return now.value;
  if (spec.default !== undefined) return spec.default as Value;
  if (spec.kind === "choice") return spec.options[0];
  if (spec.kind === "boolean") return true;
  return spec.tracks ? 1 : 0;
}

/** The rules of `below`: at which width they start and what they change. */
export function BreakpointsField({ layer, field }: FieldProps) {
  const rules = rulesOf(layer);
  const known = responsiveFields(field);
  const narrowest = Math.min(
    ...rules.flatMap((r) => (r.width === undefined ? [] : [r.width])),
  );
  const next = Number.isFinite(narrowest)
    ? Math.max(1, Math.round((narrowest * 0.75) / 10) * 10)
    : 640;
  return (
    <div className="rules">
      {rules.map((rule) => (
        <RuleGroup
          key={rule.index}
          layer={layer}
          field={field}
          rule={rule}
          known={known}
        />
      ))}
      <Button
        type="button"
        title="Change the layout while this layer is narrower than a width"
        onClick={() =>
          void runChoice(
            {
              type: "list",
              id: layer.id,
              name: field.name,
              op: "insert",
              value: { width: next },
            },
            { summary: "Add a breakpoint" },
          )
        }
      >
        <AddIcon /> Add breakpoint
      </Button>
    </div>
  );
}

function RuleGroup({
  layer,
  field,
  rule,
  known,
}: FieldProps & { rule: Rule; known: ReturnType<typeof responsiveFields> }) {
  const { index, part } = rule;
  const group = useRef<HTMLDivElement>(null);
  /** An override starts with the value that applies anyway, so somebody has to see where it is. */
  const [added, setAdded] = useState<string>();
  const isThere = !!part.parts?.some((p) => p.name === added);
  useEffect(() => {
    if (!added || !isThere) return;
    setAdded(undefined);
    const own = group.current?.querySelector(`[data-override="${added}"]`);
    const field =
      own?.querySelector<HTMLElement>("input") ??
      own?.querySelector<HTMLElement>("[role=combobox]") ??
      own?.querySelector<HTMLElement>("button");
    field?.focus();
    field?.scrollIntoView({ block: "nearest" });
    if (field instanceof HTMLInputElement) field.select();
  }, [added, isThere]);
  const title = `Below ${rule.width ?? "a computed width"}`;
  const width = partOf(layer, partName(field.name, index, "width"));
  const own = (part.parts ?? []).filter((p) => p.name !== "width");
  const unset = Object.entries(known).filter(
    ([name]) => !own.some((p) => p.name === name),
  );
  return (
    <div ref={group} className="rule" role="group" aria-label={title}>
      <header>
        <span>Below</span>
        {width && !width.locked ? (
          <NumberField layer={layer} field={width} prefix="W" />
        ) : (
          <button
            type="button"
            className="locked"
            data-nox-focus-ring=""
            title="Set in code"
            onClick={() => showCode(width?.line ?? part.line ?? layer.line)}
          >
            <Glyph name="lock" size={12} />
            <code>{width?.locked ?? part.locked ?? "code"}</code>
          </button>
        )}
        {unset.length > 0 && !part.locked && (
          <ActionMenu
            label={`Add override, ${title.toLowerCase()}`}
            triggerClassName="icon-button"
            triggerContent={<AddIcon />}
            items={unset.map(([name, spec]) => ({
              label: labelOf(name, layer),
              run: () => {
                setAdded(name);
                void setProps(layer.id, {
                  [partName(field.name, index, name)]: firstValue(layer, name, {
                    ...spec,
                    name,
                  } as Property),
                });
              },
            }))}
          />
        )}
        <Button
          type="button"
          className="icon-button"
          aria-label={`Remove rule: ${title.toLowerCase()}`}
          title="Remove this breakpoint"
          onClick={() =>
            void runChoice(
              {
                type: "list",
                id: layer.id,
                name: field.name,
                op: "remove",
                index,
              },
              { summary: "Remove a breakpoint" },
            )
          }
        >
          <CloseIcon size={12} />
        </Button>
      </header>
      {own.map((p, i) => {
        const name = partName(field.name, index, p.name ?? i);
        const inner = p.name ? partOf(layer, name) : undefined;
        return inner ? (
          <div key={name} className="override" data-override={p.name}>
            <Field layer={layer} field={inner} />
          </div>
        ) : (
          <LockedField
            key={name}
            layer={layer}
            field={
              {
                kind: "text",
                name: p.name ?? "code",
                locked: p.locked ?? "code",
                line: p.line ?? part.line,
              } as Property
            }
          />
        );
      })}
      {!own.length && (
        <p className="inspector-hint">
          Changes nothing yet. Add what is different with +.
        </p>
      )}
    </div>
  );
}

function trackEdit(
  id: string,
  given: string,
  op: "insert" | "remove",
  index?: number,
): NodeCommand {
  const { name, path } = splitName(given);
  const at = path.length ? { path } : {};
  return op === "insert"
    ? { type: "list", id, name, op, value: "1fr", ...at }
    : { type: "list", id, name, op, index: index!, ...at };
}
/** The columns or rows of a grid, each with its own size. */
export function TracksField({ layer, field }: FieldProps) {
  const { name, parts = [] } = field;
  const label = labelOf(name, layer);
  const one = label.replace(/s$/, "").toLowerCase();
  return (
    <div className="tracks" role="group" aria-label={label}>
      <Row label={label}>
        <Button
          type="button"
          title={`Make every ${one} equally wide`}
          onClick={() => void setProps(layer.id, { [name]: parts.length })}
        >
          Equal
        </Button>
        <Button
          type="button"
          className="icon-button"
          aria-label={`Add ${one}`}
          title={`Add ${one}`}
          onClick={() => void runChoice(trackEdit(layer.id, name, "insert"))}
        >
          <AddIcon />
        </Button>
      </Row>
      {parts.map((_, index) => {
        const inner = partOf(layer, partName(name, index));
        if (!inner) return null;
        return (
          <div className="track" key={index}>
            {inner.locked ? (
              <LockedField layer={layer} field={inner} />
            ) : (
              <NumberField
                layer={layer}
                field={{ ...inner, required: true } as Property}
                prefix={String(index + 1)}
              />
            )}
            <Button
              type="button"
              className="icon-button"
              aria-label={`Remove ${one} ${index + 1}`}
              title={`Remove ${one}`}
              disabled={parts.length < 2}
              onClick={() =>
                void runChoice(trackEdit(layer.id, name, "remove", index))
              }
            >
              <CloseIcon size={12} />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
