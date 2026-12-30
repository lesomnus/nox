import { useMemo, useState } from "react";
import { Button, ValueMenu } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import { askAbout } from "../agent/state";
import { showSheet } from "../code/reveal";
import { conditionalFrom, useConditional } from "../canvas/conditional";
import { contentWidth, nodeOf, useMeasured } from "../canvas/dom";
import {
  nameIn,
  notesFor,
  noteText,
  otherwise,
  partsOfField,
  styleOf,
  type Note,
} from "../state/conditional";
import { replacedBy } from "../state/class-values";
import {
  kebab,
  moveValue,
  placeFor,
  placeInside,
  ruleOfNote,
  usePlaces,
} from "../state/give-way";
import { winnerAt } from "../state/parts";
import { declarationFor } from "../state/queries";
import {
  useOpenedFiles,
  useSheetClasses,
  type SheetClass,
  type SheetFile,
} from "../state/sheets";
import { layerById, useStudio } from "../state/store";
import { Shadowing } from "./new-values";
import { labelOf } from "./sections";

type Props = {
  layer: Layer;
  fields: readonly Property[];
  /** Says which field it is about, where several share a line. */
  named?: boolean;
};
const says = (field: Property) =>
  field.value !== undefined || field.locked !== undefined || !!field.parts;
/** One of several lengths, or the color of a shadow. */
export const isPart = ({ name }: Property) => name.includes(":");

/**
 * What style sheets say about a property at some widths only, on hover and so on. Where the value
 * of the element wins over that, it offers to let the rule count again.
 */
export function Conditions({ layer, fields, named }: Props) {
  const instance = useStudio((s) => s.instance);
  const text = useConditional(layer.id, instance);
  // The field does not follow every change of its layer.
  const now = useStudio((s) => layerById(s, layer.id));
  if (!now) return null;
  return (
    <>
      {fields.filter(says).map((field) => (
        <Winner key={field.name} layer={now} field={field} />
      ))}
      {text && <Notes layer={now} fields={fields} text={text} named={named} />}
      <Shadowing layer={now} fields={fields} />
    </>
  );
}
/** Tells of a rule in `below` that wins here over the value, which then changes nothing on the canvas. */
export function Winner({ layer, field }: { layer: Layer; field: Property }) {
  const instance = useStudio((s) => s.instance);
  const below = useStudio((s) => s.below) ?? Infinity;
  const text = useMeasured(() => {
    const node = nodeOf(layer.id, instance);
    const rule = node && winnerAt(layer, field.name, contentWidth(node));
    // The field is that of this rule already.
    if (!rule || rule.width >= below) return "";
    const has = rule.value === undefined ? "" : ` with ${rule.value}`;
    return `Below ${rule.width}px of its own width, the rule${has} wins here`;
  });
  return text ? (
    <div className="field-conditions">
      <p>{text}</p>
    </div>
  ) : null;
}
/** The same for fields next to each other: one line for each that says something. */
export function PairConditions({ layer, fields }: Props) {
  const rest = fields.filter((f) => !says(f));
  return (
    <>
      {fields.filter(says).map((field) => (
        <Conditions key={field.name} layer={layer} fields={[field]} named />
      ))}
      {rest.length > 0 && <Conditions layer={layer} fields={rest} />}
    </>
  );
}

/** Goes to the field of a declaration in the section Style sheet. */
export function goToRule(
  {
    file,
    rule,
  }: Pick<NonNullable<ReturnType<typeof ruleOfNote>>, "file" | "rule">,
  styles: readonly string[],
) {
  const group = document.querySelector(
    `[data-rule="${CSS.escape(`${file.path} ${rule.id}`)}"]`,
  );
  if (!group) return showSheet(file.document, rule.line);
  const fields = [...group.querySelectorAll<HTMLElement>("[data-declaration]")];
  const name = declarationFor(
    fields.map((f) => f.dataset.declaration!),
    styles,
  );
  const field = fields.find((f) => f.dataset.declaration === name);
  if (field) {
    // A menu has the name around it.
    const control = field.matches("input")
      ? field
      : field.querySelector<HTMLElement>("[aria-haspopup=listbox]");
    control?.focus();
    if (control instanceof HTMLInputElement) control.select();
    return;
  }
  // The rule does not say it yet.
  const more = [...group.querySelectorAll<HTMLButtonElement>("[data-add]")];
  const add = declarationFor(
    more.map((f) => f.dataset.add!),
    styles,
  );
  // Nothing can be added until the uses of the class are counted.
  const button = more.find((f) => f.dataset.add === add && !f.disabled);
  (button ?? group.querySelector("button"))?.focus();
}

const none: readonly SheetClass[] = [];
function Notes({ layer, fields, text, named }: Props & { text: string }) {
  const classes = useSheetClasses(layer) ?? none;
  const notes = useMemo(
    () =>
      notesFor(
        conditionalFrom(text),
        layer,
        fields.map((f) => f.name),
        (rule) => nameIn(rule, classes),
      ),
    [text, layer, fields, classes],
  );
  const files = useOpenedFiles(
    useMemo(() => [...new Set(classes.map((c) => c.path))], [classes]),
  );
  const set = fields.filter(says);
  const shown = notes.filter((n) => !n.beaten || set.length);
  if (!shown.length) return null;
  const beaten = shown.filter((n) => n.beaten);
  const [only] = set;
  const about = named && only ? `${labelOf(only.name, layer)}: ` : "";
  return (
    <div className="field-conditions">
      {shown.map((note) => {
        const text = `${about}${noteText(note)}`;
        const rule = ruleOfNote(note, classes, files);
        const go = () =>
          goToRule(
            rule!,
            fields.flatMap((f) => partsOfField(layer, f.name)),
          );
        return (
          <p key={text}>
            {rule ? (
              <button
                type="button"
                data-nox-focus-ring=""
                title="Go to the rule in Style sheet"
                onClick={go}
              >
                {text}
              </button>
            ) : (
              text
            )}
          </p>
        );
      })}
      {beaten.length > 0 && set.length === 1 && !only.locked && (
        <Choice layer={layer} field={only} notes={beaten} classes={classes} />
      )}
    </div>
  );
}

/** Where the value counts: everywhere, or only on one side of where the rule begins to apply. */
function Choice({
  layer,
  field,
  notes,
  classes,
}: {
  layer: Layer;
  field: Property;
  notes: readonly Note[];
  classes: readonly SheetClass[];
}) {
  const files = usePlaces(notes, classes);
  const [reason, setReason] = useState("");
  const label = labelOf(field.name, layer);
  const everywhere = notes.some((n) =>
    n.rule.when.some((c) => c.is !== "width"),
  )
    ? "Always"
    : "At every width";
  const elsewhere = otherwise(notes.map((n) => n.rule.when));
  /** For each width that rules are for, the one that counts most. */
  const inside = new Map(
    notes
      .filter(({ rule }) => rule.when.every((c) => c.is === "width" && !c.of))
      .map((note) => [`Only ${note.when}`, note]),
  );
  /** What the class says already where the value would go. */
  const lost = () => {
    const place = placeFor(layer, field, notes, classes, files);
    if (!("to" in place) || place.to !== "sheet") return;
    const said = replacedBy(place, [kebab(styleOf(layer, field.name)!)]);
    return said[0]?.value;
  };
  const replaces = (value: string | undefined) =>
    value === undefined ? {} : { description: `Replaces ${value}` };
  const [wanted, setWanted] = useState(elsewhere);
  const choose = async (value: string) => {
    setReason("");
    if (value === "all") return;
    setWanted(value);
    const note = inside.get(value);
    const place = note
      ? placeInside(layer, field, note, classes, files)
      : placeFor(layer, field, notes, classes, files);
    const problem =
      "reason" in place ? place.reason : await moveValue(layer, field, place);
    if (problem) setReason(problem);
  };
  const ask = () => {
    const note = inside.get(wanted);
    const by = [...new Set((note ? [note] : notes).map((n) => n.by))].join(
      " and ",
    );
    const where = wanted[0].toLowerCase() + wanted.slice(1);
    askAbout(
      note
        ? `Let the ${label.toLowerCase()} ${String(field.value)} of this count ${where}, in place of what ${by} says there.`
        : `Let the ${label.toLowerCase()} ${String(field.value)} of this count ${where}, so that ${by} counts otherwise.`,
    );
  };
  return (
    <>
      <ValueMenu
        label={`Where the ${label.toLowerCase()} counts`}
        value="all"
        options={[
          { value: elsewhere, label: elsewhere, ...replaces(lost()) },
          ...[...inside].map(([value, note]) => ({
            ...{ value, label: value },
            ...replaces(note.value),
          })),
          { value: "all", label: everywhere },
        ]}
        choose={choose}
      />
      {reason && (
        <div className="field-conditions-reason" role="status">
          <p>{reason}</p>
          <Button type="button" variant="outline" onClick={ask}>
            Ask the assistant
          </Button>
        </div>
      )}
    </>
  );
}
