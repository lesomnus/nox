import { useState } from "react";
import { SegmentedControl } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { nodeOf, useMeasured } from "../canvas/dom";
import { spacingRegions } from "../canvas/spacing";
import { Glyph } from "../icons";
import {
  paddingMode,
  paddingProps,
  sideProps,
  simplify,
  type PaddingMode,
  type Side,
} from "../state/padding";
import { hasSeveral, partField } from "../state/shorthand";
import {
  getState,
  idsOf,
  notify,
  setEach,
  useStudio,
  withPending,
  type Value,
} from "../state/store";
import { isPart, PairConditions } from "./conditions";
import { PaddingAtWidth } from "./responsive";
import { Field, NumberField } from "./fields";

export const hasSides = (layer: Layer) =>
  !layer.html && layer.fields.some((f) => f.name === sideProps.left);
export const isPadding = (name: string) => paddingProps.includes(name);

const modes = [
  {
    value: "all",
    label: "All sides",
    icon: <Glyph name="padding" size={14} />,
  },
  {
    value: "axes",
    label: "Horizontal and vertical",
    icon: <Glyph name="paddingAxes" size={14} />,
  },
  {
    value: "sides",
    label: "Each side",
    icon: <Glyph name="paddingSides" size={14} />,
  },
];
const pairs: Record<"axes" | "sides", [prefix: string, side: Side][]> = {
  axes: [
    ["X", "left"],
    ["Y", "top"],
  ],
  sides: [
    ["L", "left"],
    ["T", "top"],
    ["R", "right"],
    ["B", "bottom"],
  ],
};

const upper = (side: Side) => side[0].toUpperCase() + side.slice(1);

/** One value for all sides, one per axis, or one per side. Others inherit what they show. */
export function Padding({
  layer,
  instance,
  inherited,
}: {
  layer: Layer;
  instance: number;
  /** What the element has where the file says nothing. */
  inherited: string | undefined;
}) {
  const least = paddingMode(layer);
  const [wanted, want] = useState<PaddingMode>("all");
  const order: PaddingMode[] = ["all", "axes", "sides"];
  // What is set has to be visible.
  const mode = order[Math.max(order.indexOf(least), order.indexOf(wanted))];
  function choose(next: PaddingMode) {
    want(next);
    if (next === "sides" || order.indexOf(next) >= order.indexOf(least)) return;
    const { model } = getState();
    const entries = idsOf(layer.id).flatMap((id) => {
      const own = model.layers.find((l) => l.id === id);
      const values = own && simplify(withPending(own), next);
      return values ? [[id, values] as const] : [];
    });
    if (entries.length) void setEach(entries);
    else notify("Code decides about the padding of this layer.");
  }
  const sizes = useMeasured(() => {
    const node = layer.id.includes(",")
      ? undefined
      : nodeOf(layer.id, instance);
    if (!node || mode === "all") return "";
    return spacingRegions(node)
      .padding.map(({ side, rect }) =>
        [
          side,
          side === "left" || side === "right" ? rect.width : rect.height,
        ].join(),
      )
      .join(" ");
  });
  const measured = (side: Side) => {
    const found = sizes.split(" ").find((size) => size.startsWith(side));
    return found ? Number(found.split(",")[1]) : undefined;
  };
  const field = (name: string) => layer.fields.find((f) => f.name === name);
  const all = field("padding");
  const isBelow = useStudio(
    (s) =>
      s.below !== undefined &&
      layer.fields.some((f) => f.kind === "breakpoints"),
  );
  const isSet = (name: string) => {
    const own = field(name);
    return own?.value !== undefined || own?.locked !== undefined;
  };
  /** Whether a property for this side or its axis wins over the one for all of them. */
  const says = (side: Side) =>
    isSet(sideProps[side]) ||
    isSet(side === "left" || side === "right" ? "paddingX" : "paddingY");
  const shown =
    mode === "all"
      ? []
      : pairs[mode].flatMap(([prefix, side]) => {
          const name = mode === "sides" ? sideProps[side] : `padding${prefix}`;
          // One of the values of the padding, unless a property of its own says it.
          const part = mode === "sides" ? upper(side) : prefix;
          const own =
            all && !all.locked && hasSeveral(all.value as Value) && !says(side)
              ? partField(all, part)
              : field(name);
          return own ? [{ prefix, side, name, own }] : [];
        });
  return (
    <>
      <div className="field">
        <div className="field-label">
          <span>Sides</span>
        </div>
        <div className="field-control">
          <SegmentedControl
            label="Padding sides"
            size="compact"
            iconOnly
            value={mode}
            options={modes}
            onChange={(next) => choose(next as PaddingMode)}
          />
        </div>
      </div>
      {mode === "all" && all && (
        <Field layer={layer} field={all} inherited={inherited} />
      )}
      {mode !== "all" && (
        <>
          <div className="field-pair">
            {shown.map(({ prefix, side, name, own }) =>
              own.locked ? (
                <Field key={name} layer={layer} field={own} />
              ) : (
                <NumberField
                  key={name}
                  layer={layer}
                  field={own}
                  prefix={prefix}
                  measured={measured(side)}
                />
              ),
            )}
          </div>
          <PairConditions
            layer={layer}
            fields={[
              ...new Set(shown.map(({ own }) => (isPart(own) ? all! : own))),
            ].filter((f) => !f.locked)}
          />
        </>
      )}
      {isBelow && <PaddingAtWidth layer={layer} />}
    </>
  );
}
