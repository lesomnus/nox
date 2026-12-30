import { Fragment, useState, type ReactNode } from "react";
import { SegmentedControl, ValueMenu } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import { Glyph } from "../icons";
import { appInfo } from "../state/app";
import { isUtility } from "../state/html";
import {
  borderOf,
  borderSides,
  corners,
  cornersOf,
  joinBorder,
  joinShadow,
  newShadow,
  partField,
  shadowOf,
  type Corner,
} from "../state/shorthand";
import { setValues } from "../state/class-values";
import { inheritedFor, type Inherited } from "./computed";
import { Conditions, PairConditions } from "./conditions";
import { Field, NumberField, reset, Row } from "./fields";
import { isMixed } from "./merge";
import { labelOf, spokenName } from "./sections";

/*
 * How a layer looks, in the order of Figma. Each kind of layer says the same things under other
 * names, and `docs/guide.md` tells where a change is written.
 */
const fills = ["background", "backgroundColor"];
const lines = ["borderWidth", "borderStyle", "borderColor"];
const cornerName = (corner: Corner) => `border${corner}Radius`;
const own = (name: string) => name.replace(/^style\//, "");
const consumed: ReadonlySet<string> = new Set([
  ...fills,
  ...lines,
  ...borderSides,
  ...corners.map(cornerName),
  ...["border", "radius", "borderRadius", "boxShadow", "opacity"],
]);
/** Whether these controls stand for a field, so that the list leaves it out. */
export const isAppearance = ({ name }: Property) => consumed.has(own(name));

/** What a primitive calls it. */
const twinOf = (name: string) =>
  /Radius$/.test(name)
    ? "radius"
    : /^background/.test(name)
      ? "background"
      : /^border/.test(name)
        ? "border"
        : name;

const isSet = (field: Property | undefined): field is Property =>
  !!field &&
  (field.value !== undefined || field.locked !== undefined || isMixed(field));

type Props = { layer: Layer; inherited: Inherited };
type Part = Props & {
  find: (name: string) => Property | undefined;
  field: (name: string) => Property | undefined;
  show: (field: Property | undefined) => ReactNode;
};

export function Appearance({ layer, inherited }: Props) {
  const find = (name: string) => layer.fields.find((f) => f.name === name);
  /** The property of the component, or else the style that stands in for it. */
  const field = (name: string) => find(name) ?? find(`style/${name}`);
  const show = (field: Property | undefined) =>
    field && (
      <Field
        key={field.name}
        layer={layer}
        field={field}
        inherited={inheritedFor(inherited, field.name)}
      />
    );
  const part = { layer, inherited, find, field, show };
  const fill = fills.map(find).filter(isSet);
  // What a `style` says about something that the component has a property for wins over it.
  const overrides = layer.fields.filter(
    (f) =>
      f.name.startsWith("style/") &&
      isAppearance(f) &&
      isSet(f) &&
      !borderSides.some((side) => side === own(f.name)) &&
      find(twinOf(own(f.name))),
  );
  const shadow = field("boxShadow");
  return (
    <>
      {fill.length
        ? fill.map(show)
        : show(
            isUtility(layer, "backgroundColor")
              ? field("backgroundColor")
              : field("background"),
          )}
      <BorderFields {...part} />
      <RadiusFields {...part} />
      {shadow && <ShadowFields {...part} base={shadow} />}
      {show(field("opacity"))}
      {overrides.map(show)}
    </>
  );
}

/** One line around the element. Its width and its style show once there is one. */
function BorderFields(part: Part) {
  const { layer, field, show, inherited } = part;
  const whole = field("border");
  const longhands = lines.map(field);
  const [width, style, color] = longhands;
  const utility = isUtility(layer, "borderWidth");
  const parts = longhands.filter(isSet);
  const bySide = borderSides.some((side) => isSet(field(side)));
  if (!utility && !parts.length)
    return (
      <>
        {!bySide && show(whole)}
        {whole && !whole.locked && borderOf(whole.value) && isSet(whole) && (
          <>
            {show(partField(whole, "width"))}
            {show(partField(whole, "style"))}
          </>
        )}
        <SideFields {...part} />
      </>
    );
  const visible = parts.length > 0 || (inherited.borderWidth ?? "0") !== "0";
  return (
    <>
      {isSet(whole) && show(whole)}
      {show(width)}
      {visible && show(style)}
      {visible && show(color)}
    </>
  );
}

const sideModes = [
  { value: "all", label: "All sides", icon: <Glyph name="Box" size={14} /> },
  {
    value: "each",
    label: "Each side",
    icon: <Glyph name="paddingSides" size={14} />,
  },
];
/** One line for all sides, or one for each, such as a line under a heading. */
function SideFields({ layer, field, show, inherited }: Part) {
  const [wanted, want] = useState(false);
  const whole = field("border");
  const sides = borderSides.map(field).filter((f) => f !== undefined);
  if (sides.length < 4 || whole?.locked) return null;
  const set = sides.filter(isSet);
  const each = set.length > 0 || wanted;
  const choose = (mode: string) => {
    want(mode === "each");
    if (mode === "each" ? !whole || !isSet(whole) : !set.length) return;
    // React loses a side that is taken away next to a value for all of them.
    const line = borderOf((mode === "each" ? whole! : set[0]).value);
    if (!line || !whole) return;
    void setValues(
      layer.id,
      mode === "each"
        ? {
            [whole.name]: undefined,
            ...Object.fromEntries(
              sides.map((f) => [f.name, joinBorder(line, false)]),
            ),
          }
        : {
            ...Object.fromEntries(set.map((f) => [f.name, undefined])),
            [whole.name]: joinBorder(line, !!whole.tokens),
          },
    );
  };
  return (
    <>
      <Row label="Sides">
        <SegmentedControl
          label="Border sides"
          size="compact"
          iconOnly
          value={each ? "each" : "all"}
          options={sideModes}
          onChange={choose}
        />
      </Row>
      {each && (
        <div className="field-pair">
          {sides.map((side, i) =>
            side.locked ? (
              <Field key={side.name} layer={layer} field={side} />
            ) : (
              <NumberField
                key={side.name}
                layer={layer}
                field={partField(side, "width")}
                prefix={"TRBL"[i]}
                inherited={inheritedFor(
                  inherited,
                  `${own(borderSides[i])}:width`,
                )}
              />
            ),
          )}
        </div>
      )}
      {set.map((side) => (
        <Fragment key={side.name}>
          {!side.locked && show(side)}
          {!side.locked && show(partField(side, "style"))}
        </Fragment>
      ))}
    </>
  );
}

const cornerModes = [
  {
    value: "all",
    label: "All corners",
    icon: <Glyph name="corners" size={14} />,
  },
  {
    value: "each",
    label: "Each corner",
    icon: <Glyph name="corner" size={14} />,
  },
];
const cornerPairs: [prefix: string, corner: Corner][] = [
  ["TL", "TopLeft"],
  ["TR", "TopRight"],
  ["BL", "BottomLeft"],
  ["BR", "BottomRight"],
];
/** One radius for all corners, or one for each. */
function RadiusFields({ layer, find, field, show, inherited }: Part) {
  const [wanted, want] = useState(false);
  const base = find("radius") ?? field("borderRadius");
  if (!base) return null;
  if (base.locked) return show(base);
  const all = cornersOf(base.value);
  const longhands = corners.map((c) => field(cornerName(c)));
  const differ =
    longhands.some(isSet) || (!!all && all.some((r) => r !== all[0]));
  const each = !!all && (differ || wanted);
  const longhand = isUtility(layer, "borderTopLeftRadius");
  /** The corner as a field of its own, or as a part of the value for all of them. */
  const cornerField = (corner: Corner) => {
    const own = field(cornerName(corner));
    return own && (longhand || isSet(own)) ? own : partField(base, corner);
  };
  const choose = (mode: string) => {
    want(mode === "each");
    if (mode === "each" || !differ) return;
    // The first corner stands for all of them, as the first side does for a padding.
    const first = longhands[0]?.value ?? all?.[0];
    void setValues(layer.id, {
      ...Object.fromEntries(
        longhands.flatMap((f) => (isSet(f) ? [[f.name, undefined]] : [])),
      ),
      [base.name]: first,
    });
  };
  return (
    <>
      {!each && show(base)}
      <Row
        label={each ? labelOf(base.name, layer) : "Corners"}
        onReset={each && isSet(base) && reset(layer, base)}
      >
        <SegmentedControl
          label="Corners"
          size="compact"
          iconOnly
          value={each ? "each" : "all"}
          options={cornerModes}
          onChange={choose}
        />
      </Row>
      {each && (
        <div className="field-pair">
          {cornerPairs.map(([prefix, corner]) => {
            const own = cornerField(corner);
            return own.locked ? (
              <Field key={corner} layer={layer} field={own} />
            ) : (
              <NumberField
                key={corner}
                layer={layer}
                field={own}
                prefix={prefix}
                inherited={
                  isSet(base)
                    ? String(all?.[corners.indexOf(corner)] ?? 0)
                    : inheritedFor(inherited, cornerName(corner))
                }
              />
            );
          })}
        </div>
      )}
      {each && (
        <PairConditions
          layer={layer}
          fields={
            isSet(base)
              ? [base, ...longhands.filter(isSet)]
              : longhands.filter((f) => f !== undefined)
          }
        />
      )}
    </>
  );
}

/** Where to start. The theme of Nox has no shadows, and a line does most of their work. */
const shadows: Record<string, string> = {
  Small: joinShadow({ ...newShadow, y: 1, blur: 2 }),
  Medium: joinShadow(newShadow),
  Large: joinShadow({ ...newShadow, y: 12, blur: 32 }),
};
function ShadowFields({
  layer,
  base,
  show,
  inherited,
}: Part & { base: Property }) {
  if (base.locked) return show(base);
  const { name } = base;
  const named = isUtility(layer, name) && appInfo().utilities?.shadows;
  const options = named
    ? Object.keys(named)
        .filter((key) => key !== "none")
        .map((key) => ({
          value: key,
          label: key === "DEFAULT" ? "Default" : key,
        }))
    : Object.entries(shadows).map(([label, value]) => ({ value, label }));
  const value = base.value === undefined ? "" : String(base.value);
  const known = options.find((option) => option.value === value);
  const parts = known && named ? undefined : shadowOf(value);
  const number = (part: string, prefix: string) => (
    <NumberField
      key={part}
      layer={layer}
      field={partField(base, part)}
      prefix={prefix}
    />
  );
  return (
    <>
      <Row label={labelOf(name, layer)} onReset={reset(layer, base)}>
        <ValueMenu
          label={spokenName(name, layer)}
          value={value}
          display={
            isMixed(base)
              ? "Mixed"
              : !value
                ? inheritedFor(inherited, name) || "None"
                : value === "none"
                  ? "None"
                  : (known?.label ?? "Custom")
          }
          muted={!isSet(base)}
          options={[
            { value: "none", label: "None" },
            ...options,
            ...(value && !known && value !== "none"
              ? [{ value, label: "Custom" }]
              : []),
          ]}
          choose={(next) =>
            setValues(layer.id, {
              [name]:
                next === "none" && inherited.boxShadow === "None"
                  ? undefined
                  : next,
            })
          }
        />
      </Row>
      <Conditions layer={layer} fields={[base]} />
      {parts && (
        <>
          <div className="field-pair">
            {number("x", "X")}
            {number("y", "Y")}
            {number("blur", "B")}
            {number("spread", "S")}
          </div>
          {show(partField(base, "color"))}
        </>
      )}
      {value && value !== "none" && !known && !parts && (
        <p className="inspector-hint">
          <code>{value}</code>
        </p>
      )}
    </>
  );
}
