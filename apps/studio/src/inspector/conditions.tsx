import { useMemo, useState } from "react";
import { Button, ValueMenu } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import { askAbout } from "../agent/state";
import { conditionalFrom, useConditional } from "../canvas/conditional";
import {
  nameIn,
  notesFor,
  noteText,
  otherwise,
  type Note,
} from "../state/conditional";
import { moveValue, placeFor, usePlaces } from "../state/elsewhere";
import { useSheetClasses, type SheetClass } from "../state/sheets";
import { layerById, useStudio } from "../state/store";
import { labelOf } from "./sections";

type Props = {
  layer: Layer;
  fields: readonly Property[];
  /** Says which field it is about, where several share a line. */
  named?: boolean;
};
const says = (field: Property) =>
  field.value !== undefined || field.locked !== undefined || !!field.parts;

/**
 * What style sheets say about a property at some widths only, on hover and so on. Where the value
 * of the element wins over that, it offers to let the rule count again.
 */
export function Conditions({ layer, fields, named }: Props) {
  const instance = useStudio((s) => s.instance);
  const text = useConditional(layer.id, instance);
  // The field does not follow every change of its layer.
  const now = useStudio((s) => layerById(s, layer.id));
  if (!text || !now) return null;
  return <Notes layer={now} fields={fields} text={text} named={named} />;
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
  const set = fields.filter(says);
  const shown = notes.filter((n) => !n.beaten || set.length);
  if (!shown.length) return null;
  const beaten = shown.filter((n) => n.beaten);
  const [only] = set;
  const about = named && only ? `${labelOf(only.name, layer)}: ` : "";
  return (
    <div className="field-conditions">
      {shown.map((note) => (
        <p key={noteText(note)}>
          {about}
          {noteText(note)}
        </p>
      ))}
      {beaten.length > 0 && set.length === 1 && !only.locked && (
        <Choice layer={layer} field={only} notes={beaten} classes={classes} />
      )}
    </div>
  );
}

/** Where the value counts: everywhere, or only where the rule does not apply. */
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
  const choose = async (value: string) => {
    setReason("");
    if (value === "all") return;
    const place = placeFor(layer, field, notes, classes, files);
    const problem =
      "reason" in place ? place.reason : await moveValue(layer, field, place);
    if (problem) setReason(problem);
  };
  const ask = () => {
    const by = [...new Set(notes.map((n) => n.by))].join(" and ");
    const where = elsewhere[0].toLowerCase() + elsewhere.slice(1);
    askAbout(
      `Let the ${label.toLowerCase()} ${String(field.value)} of this count ${where}, so that ${by} counts otherwise.`,
    );
  };
  return (
    <>
      <ValueMenu
        label={`Where the ${label.toLowerCase()} counts`}
        variant="compact"
        value="all"
        options={[
          { value: "else", label: elsewhere },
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
