import { useState } from "react";
import { Button } from "@lesomnus/nox";
import { openAsk, sendAsk, useAssistant } from "../agent/state";
import { tidyPrompt } from "../agent/tidy";
import { useUntidy } from "../canvas/untidy";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import {
  consented,
  getState,
  isStill,
  layerById,
  nameOfLayer,
  run,
  selectNear,
  useStudio,
} from "../state/store";
import { commandsOf, isExact, lookText, type Finding } from "../state/tidy";
import { labelOf } from "./sections";
import "./tidy.css";

/** Applies what leaves the screen as it is, as one step in the history. */
function applyAll(findings: readonly Finding[]) {
  const at = getState().model.revision;
  const ids = [...new Set(findings.flatMap((f) => f.layers))];
  const count = findings.length;
  const summary = `Tidy ${count === 1 ? "1 value" : `${count} values`}`;
  return consented(
    ids,
    findings.some((f) => f.kind === "wrapper"),
    () => run(commandsOf(findings), { at, summary }),
  );
}

// It stays open while the selection moves from one layer to the next.
let opened = false;
/** What is untidy about the selected layers or the screen, and the two ways to tidy up. */
export function Tidy({ selection }: { selection: readonly string[] }) {
  const findings = useUntidy(selection);
  const still = useStudio(isStill);
  const asks = useAssistant((s) => !!s.status?.available && !s.external);
  const [open, setOpen] = useState(opened);
  if (!findings.length || still) return null;
  const exact = findings.filter(isExact);
  const others = findings.filter((f) => !isExact(f));
  const toggle = () => setOpen((opened = !open));
  const ask = () => {
    openAsk();
    // Without an exact one there is no rest.
    void sendAsk(tidyPrompt(selection.length, exact.length > 0));
  };
  return (
    <section className="inspector-section tidy" aria-label="Tidy">
      <button
        type="button"
        className="tidy-toggle"
        data-nox-focus-ring=""
        aria-expanded={open}
        title="Values that the project has a better place for"
        onClick={toggle}
      >
        <Glyph name="tidy" size={14} />
        Tidy · {findings.length}
        <Glyph name="chevron" size={12} />
      </button>
      {open && (
        <>
          <Group title="Exact" hint="The screen stays as it is." of={exact} />
          <Group
            title="For you to look at"
            hint="The screen can change."
            of={others}
          />
          <div className="tidy-actions">
            {exact.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void applyAll(exact)}
              >
                {exact.length === 1
                  ? "Apply the exact one"
                  : `Apply ${exact.length} exact ones`}
              </Button>
            )}
            {asks && others.length > 0 && (
              <Button type="button" variant="outline" onClick={ask}>
                {`Ask the assistant for ${exact.length ? "the other " : ""}${others.length}`}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Group({
  title,
  hint,
  of,
}: {
  title: string;
  hint: string;
  of: readonly Finding[];
}) {
  if (!of.length) return null;
  return (
    <div role="group" aria-label={title}>
      <h4 title={hint}>{title}</h4>
      <ul>
        {of.map((finding) => (
          <Row
            key={`${finding.kind} ${finding.layers} ${finding.property}`}
            finding={finding}
          />
        ))}
      </ul>
    </div>
  );
}
function Row({ finding }: { finding: Finding }) {
  const { layers, property, has, to, note } = finding;
  const layer = useStudio((s) => layerById(s, layers[0]));
  if (!layer) return null;
  const by = lookText(finding);
  const many = layers.length > 1 ? ` and ${layers.length - 1} more` : "";
  // A wrapper has none.
  const called = property
    .split(", ")
    .map((name) => name && labelOf(name, layer))
    .join(", ");
  return (
    <li>
      <button
        type="button"
        data-nox-focus-ring=""
        title="Select it"
        onClick={() => {
          selectNear(layer.id);
          reveal(layer.id);
        }}
      >
        <b>
          {nameOfLayer(layer)}
          {many}
        </b>
        {called && <span>{called}</span>}
        <code>{to ? `${has} → ${to}` : has}</code>
        {(by || note) && <small>{[by, note].filter(Boolean).join(". ")}</small>}
      </button>
    </li>
  );
}
