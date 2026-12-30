import { useState } from "react";
import { Button, ValueMenu } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import {
  homeKey,
  movable,
  moveToClass,
  replacedBy,
  sendNewValues,
  shadowedBy,
  useClassValuesOf,
  type ClassValues,
  type Home,
} from "../state/class-values";
import { styleOf } from "../state/conditional";
import { kebab } from "../state/give-way";
import { usesOf } from "../state/sheets";
import { labelOf } from "./sections";

const listed = (names: readonly string[]) => {
  const few =
    names.length > 4
      ? [...names.slice(0, 3), `${names.length - 3} more`]
      : names;
  return few.length > 1
    ? `${few.slice(0, -1).join(", ")} and ${few.at(-1)}`
    : few.join("");
};
/** What is lost where something goes, such as `replaces 8px`. */
export const replaces = (home: Home, names: readonly string[]) => {
  const lost = replacedBy(home, names);
  return !lost.length
    ? ""
    : names.length === 1
      ? `replaces ${lost[0].value}`
      : `replaces ${listed(lost.map((l) => `${l.name} ${l.value}`))}`;
};

/** Says whether the fields change the element or its class, and lets somebody choose. */
export function NewValues({ values }: { values: ClassValues }) {
  const { saved, homes, home } = values;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!homes.length) return null;
  const target = home ?? homes[0];
  const names = movable(saved);
  const reach = home && usesOf(home.file, home.className);
  const lost = replaces(target, names);
  return (
    <section className="inspector-section new-values" aria-label="New values">
      <h3>New values go to</h3>
      <ValueMenu
        label="New values go to"
        value={home ? homeKey(home) : ""}
        options={[
          ...homes.map((h) => ({
            value: homeKey(h),
            label: `.${h.className}`,
            description: h.file.path.split("/").at(-1),
          })),
          {
            value: "",
            label: "This element only",
            description: "Wins at every width and on hover",
          },
        ]}
        choose={(value) =>
          sendNewValues(homes.find((h) => homeKey(h) === value))
        }
      />
      {reach?.shared && reach.count > 1 && (
        <p className="inspector-hint">
          {reach.count} elements have .{home!.className}, and all of them
          change.
        </p>
      )}
      {names.length > 0 && (
        <>
          <p className="inspector-hint">
            This element says {listed(names)} for itself, which wins at every
            width.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            title={lost && `It ${lost}`}
            onClick={async () => {
              setBusy(true);
              setReason((await moveToClass(saved, target)) ?? "");
              setBusy(false);
            }}
          >
            Move all to .{target.className}
          </Button>
          {lost && (
            <p className="inspector-hint">
              This {lost} in .{target.className}.
            </p>
          )}
        </>
      )}
      {reason && (
        <p className="field-note" role="alert">
          {reason}
        </p>
      )}
    </section>
  );
}

/** Moves one value of the element into the rule of a class, which it wins over. */
export function MoveToClass({
  layer,
  name,
  home,
}: {
  layer: Layer;
  /** In CSS. */
  name: string;
  home: Home;
}) {
  const [reason, setReason] = useState("");
  const lost = replaces(home, [name]);
  return (
    <>
      <button
        type="button"
        className="link"
        data-nox-focus-ring=""
        aria-label={`Move ${name} to .${home.className}${lost && `, ${lost}`}`}
        title={`Then the rule of .${home.className} says it, and another one can win at some widths`}
        onClick={async () =>
          setReason((await moveToClass(layer, home, [name])) ?? "")
        }
      >
        Move to .{home.className}
        {lost && ` (${lost})`}
      </button>
      {reason && <span role="alert">{reason}</span>}
    </>
  );
}

/** For fields whose value belongs to the element and keeps a rule of its class from counting. */
export function Shadowing({
  layer,
  fields,
}: {
  layer: Layer;
  fields: readonly Property[];
}) {
  const values = useClassValuesOf(layer.id);
  if (!values) return null;
  const { saved } = values;
  const known = movable(saved);
  return fields.map(({ name }) => {
    const field = saved.fields.find((f) => f.name === name);
    const style = styleOf(saved, name);
    if (!style || field?.value === undefined || field.locked) return null;
    const css = kebab(style);
    const over = known.includes(css) ? shadowedBy(values, name) : undefined;
    if (!over) return null;
    return (
      <p key={name} className="field-shadows">
        {fields.length > 1 && `${labelOf(name, layer)}: `}
        Wins over .{over.className}
        {over.when && ` ${over.when}`}.{" "}
        <MoveToClass layer={saved} name={css} home={over} />
      </p>
    );
  });
}
