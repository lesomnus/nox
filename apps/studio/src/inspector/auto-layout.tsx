import { memo, useRef, type CSSProperties } from "react";
import { SegmentedControl, ToggleButton } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { fieldOf } from "../canvas/edits";
import { Glyph } from "../icons";
import { alignments } from "../state/align";
import { isStyled } from "../state/padding";
import { setProps } from "../state/store";
import { Conditions, Winner } from "./conditions";
import { isMixed } from "./merge";
import { Field, Row } from "./fields";

const ends = ["start", "center", "end"] as const;
const across = ["left", "center", "right"];
const down = ["top", "middle", "bottom"];

const own = [
  "direction",
  "align",
  "justify",
  "gap",
  "wrap",
  "rowGap",
  "columnGap",
];
/** Whether what is shown here stayed the same, such as while the width is dragged. */
const sameLayout = (a: { layer: Layer }, b: { layer: Layer }) =>
  a.layer.id === b.layer.id &&
  a.layer.line === b.layer.line &&
  own.every((name) => fieldOf(a.layer, name) === fieldOf(b.layer, name)) &&
  // Fields that code decides tell their lines.
  (a.layer.opening === b.layer.opening ||
    !own.some((name) => fieldOf(a.layer, name)?.locked)) &&
  fieldOf(a.layer, "style/gap") === fieldOf(b.layer, "style/gap");

/** Direction, alignment, gap and wrapping of a Stack in Figma's terms. */
export const AutoLayout = memo(function AutoLayout({
  layer,
}: {
  layer: Layer;
}) {
  const direction = fieldOf(layer, "direction")!;
  const align = fieldOf(layer, "align")!;
  const justify = fieldOf(layer, "justify")!;
  const gap = fieldOf(layer, "gap");
  const wrap = fieldOf(layer, "wrap");
  const row = (direction.value ?? "column") === "row";
  const alignment = String(align.value ?? "stretch");
  const distribution = String(justify.value ?? "start");
  // No cell stands for layers that differ, but choosing one still aligns them all.
  const mixed = isMixed(align) || isMixed(justify);
  const fixed = !!direction.locked || !!align.locked || !!justify.locked;
  const gaps = ["rowGap", "columnGap"].flatMap((name) => {
    const field = fieldOf(layer, name);
    return field && (field.value !== undefined || field.locked) ? [field] : [];
  });
  const grid = useRef<HTMLDivElement>(null);
  const spread = distribution.startsWith("space");

  // The main axis follows the direction, so a cell means the same place on
  // screen for rows and columns.
  const cellAt = (x: number, y: number) => ({
    align: ends[row ? y : x],
    justify: ends[row ? x : y],
  });
  const selected = (x: number, y: number) => {
    const cell = cellAt(x, y);
    return !mixed && cell.align === alignment && cell.justify === distribution;
  };
  const cells = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => ({ x, y })));
  const active = cells.findIndex(({ x, y }) => selected(x, y));
  const choose = (x: number, y: number) =>
    void setProps(layer.id, cellAt(x, y));
  return (
    <>
      {direction.locked ? (
        <Field layer={layer} field={direction} />
      ) : (
        <Row label="Direction">
          <SegmentedControl
            label="Direction"
            iconOnly
            value={isMixed(direction) ? "" : row ? "row" : "column"}
            options={[
              {
                value: "column",
                label: "Column",
                icon: <Glyph name="Stack" />,
              },
              { value: "row", label: "Row", icon: <Glyph name="StackRow" /> },
            ]}
            onChange={(value) => void setProps(layer.id, { direction: value })}
          />
          {wrap && !wrap.locked && (
            <ToggleButton
              className="icon-button"
              effect="none"
              aria-label="Wrap"
              title="Wrap onto new lines"
              pressed={!!wrap.value}
              onPressedChange={(value) =>
                void setProps(layer.id, { wrap: value || undefined })
              }
            >
              <Glyph name="wrap" />
            </ToggleButton>
          )}
        </Row>
      )}
      {!direction.locked && (
        <>
          {/* One that nobody set is a column, which a rule can change as well. */}
          {direction.value === undefined && (
            <Winner layer={layer} field={direction} />
          )}
          <Conditions layer={layer} fields={[direction]} />
        </>
      )}
      {!fixed && (
        <Row label="Alignment">
          <div
            ref={grid}
            role="radiogroup"
            aria-label="Alignment"
            className="alignment"
            data-row={row}
          >
            {cells.map(({ x, y }, index) => (
              <button
                key={index}
                type="button"
                role="radio"
                aria-checked={index === active}
                aria-label={`Align ${down[y]} ${across[x]}`}
                // The same with the keyboard, when everything in it is selected.
                title={`Align ${down[y]} ${across[x]} (${keysFor("y", y)}, ${keysFor("x", x)} with all of its children selected)`}
                tabIndex={index === Math.max(0, active) ? 0 : -1}
                data-near={
                  // Stretch and space-between only fix one of the two axes.
                  active < 0 &&
                  !mixed &&
                  (cellAt(x, y).align === alignment ||
                    alignment === "stretch" ||
                    alignment === "baseline") &&
                  (cellAt(x, y).justify === distribution || spread)
                }
                onClick={() => choose(x, y)}
                onKeyDown={(e) => {
                  const by = {
                    ArrowLeft: -1,
                    ArrowRight: 1,
                    ArrowUp: -3,
                    ArrowDown: 3,
                  }[e.key];
                  const next = cells[index + (by ?? 0)];
                  if (!by || !next || (by % 3 !== 0 && next.y !== y)) return;
                  e.preventDefault();
                  (grid.current?.children[index + by] as HTMLElement)?.focus();
                  choose(next.x, next.y);
                }}
              >
                <span aria-hidden="true" style={bars(x, y, row)}>
                  <i />
                  <i />
                  <i />
                </span>
              </button>
            ))}
          </div>
        </Row>
      )}
      <Field layer={layer} field={align} />
      <Field layer={layer} field={justify} />
      {gap && !isStyled(layer, "gap", ["gap"]) && (
        <Field layer={layer} field={gap} />
      )}
      {gaps.map((field) => (
        <Field key={field.name} layer={layer} field={field} />
      ))}
      {wrap?.locked && <Field layer={layer} field={wrap} />}
    </>
  );
}, sameLayout);
const keysFor = (axis: "x" | "y", place: number) =>
  alignments
    .find((a) => a.axis === axis && a.to === ends[place])!
    .keys.join("+");
const bars = (x: number, y: number, row: boolean): CSSProperties => ({
  flexDirection: row ? "row" : "column",
  alignItems: ends[row ? y : x],
});
