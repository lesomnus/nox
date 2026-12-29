import { useEffect, useRef, useState } from "react";
import { ActionMenu, Button, SegmentedControl } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import type { Layer, NodeCommand, Property } from "../../../../tooling/catalog";
import { askAbout } from "../agent/state";
import { widestOf } from "../canvas/conditional";
import { contentWidth, nodesOf, useMeasured } from "../canvas/dom";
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
import { queryOf, queryWords, whenOf } from "../state/queries";
import { useOpenedFiles, useSheetClasses } from "../state/sheets";
import {
  getState,
  runChoice,
  setProps,
  setState,
  useStudio,
  type Value,
} from "../state/store";
import { goToRule } from "./conditions";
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

/** How long a layer stays the same before the hidden frame has to measure it. */
const SETTLED_MS = 600;
/** How wide a layer gets at most, if every frame shows it narrower than a rule asks for. */
function useWidest(id: string, limit: number | undefined) {
  const revision = useStudio((s) => s.model.revision);
  const now = useMeasured(() => {
    const { frames } = getState();
    const all = frames.flatMap((_, frame) => nodesOf(id, frame));
    return all.length ? Math.max(...all.map(contentWidth)) : undefined;
  });
  const isOpen = limit !== undefined && now !== undefined && now < limit;
  const [found, setFound] = useState<{ of: string; widest: number }>();
  const of = `${revision} ${id}`;
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    const timer = setTimeout(() => {
      widestOf(id).then(
        (widest) => current && setFound({ of, widest }),
        // The rule stays without a remark if the screen does not load there.
        () => {},
      );
    }, SETTLED_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [isOpen, id, of]);
  return isOpen && found?.of === of ? Math.max(found.widest, now) : undefined;
}
/** Says whose width a rule is about, and if that never gets as wide. */
function OwnWidth({ layer, limit }: { layer: Layer; limit: number }) {
  const instance = useStudio((s) => s.instance);
  const now = useMeasured(() => {
    const nodes = nodesOf(layer.id);
    const node = nodes[instance] ?? nodes[0];
    return node && Math.round(contentWidth(node));
  });
  const widest = useWidest(layer.id, limit);
  return (
    <>
      <p className="inspector-hint">
        Below {limit}px of this {layer.name}’s own width
        {now !== undefined && ` (now ${now}px)`}, not of the screen
      </p>
      {widest !== undefined && widest < limit && (
        <p className="rule-warning" role="note">
          Always applies: this {layer.name} is never wider than{" "}
          {Math.round(widest)}px.
        </p>
      )}
    </>
  );
}

/**
 * Why no rule of a layer has a padding, and what can have one for some widths: a media query, which
 * is about the page.
 */
export function PaddingAtWidth({ layer }: { layer: Layer }) {
  const classes = useSheetClasses(layer) ?? [];
  const files = useOpenedFiles([...new Set(classes.map((c) => c.path))]);
  const [first] = classes.flatMap(({ path, name }) => {
    const file = files.find((f) => f.path === path);
    return (file?.rules ?? []).flatMap((rule) => {
      const query = queryOf(file!.rules, rule);
      return query &&
        !rule.locked &&
        rule.name === `.${name}` &&
        whenOf(query).some((c) => c.is === "width" && c.than.startsWith("<"))
        ? [{ file: file!, rule, called: `${rule.name} ${queryWords(query)}` }]
        : [];
    });
  });
  const padding = layer.fields.find((f) => f.name === "padding")?.value;
  const ask = () =>
    askAbout(
      `Give this ${layer.name} a smaller padding only where the page is narrow, with a CSS rule in a media query such as @media (max-width: 640px).${padding === undefined ? "" : ` Everywhere else the padding stays ${String(padding)}.`}`,
    );
  return (
    <div className="rule-padding" role="note">
      <p>
        A breakpoint cannot change the padding: it measures the width inside of
        it, so the rule could switch itself on and off. A media query in a style
        sheet can, because it is about the page.
      </p>
      {first && (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            goToRule(first, [
              "paddingTop",
              "paddingRight",
              "paddingBottom",
              "paddingLeft",
            ])
          }
        >
          Go to {first.called}
        </Button>
      )}
      <Button type="button" variant="outline" onClick={ask}>
        Ask the assistant
      </Button>
    </div>
  );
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
  const [padding, setPadding] = useState(false);
  const hasPadding = layer.fields.some((f) => f.name === "padding");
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
            items={[
              ...unset.map(([name, spec]) => ({
                label: labelOf(name, layer),
                run: () => {
                  setAdded(name);
                  void setProps(layer.id, {
                    [partName(field.name, index, name)]: firstValue(
                      layer,
                      name,
                      { ...spec, name } as Property,
                    ),
                  });
                },
              })),
              // People look for it here, so it says what can have it.
              ...(hasPadding && !Object.hasOwn(known, "padding")
                ? [{ label: "Padding…", run: () => setPadding(true) }]
                : []),
            ]}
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
      {rule.width !== undefined && (
        <OwnWidth layer={layer} limit={rule.width} />
      )}
      {padding && <PaddingAtWidth layer={layer} />}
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
