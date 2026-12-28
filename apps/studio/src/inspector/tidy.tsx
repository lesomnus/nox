import { useState } from "react";
import { Button, SegmentedControl } from "@lesomnus/nox";
import { askToTidy, useAssistant } from "../agent/state";
import { tidyPrompt } from "../agent/tidy";
import { useUntidy } from "../canvas/untidy";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import {
  consented,
  getState,
  hover,
  isStill,
  layerById,
  nameOfLayer,
  run,
  selectNear,
  useStudio,
} from "../state/store";
import {
  commandsOf,
  isExact,
  lookText,
  textNear,
  type Finding,
  type FindingKind,
} from "../state/tidy";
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
    summary,
    () => run(commandsOf(findings), { at, summary }),
  );
}

// It stays open while the selection moves from one layer to the next.
let opened = false;
type Filter = "all" | "exact" | "looks";
let filter: Filter = "all";
/** What is untidy about the selected layers or the screen, and the two ways to tidy up. */
export function Tidy({ selection }: { selection: readonly string[] }) {
  const findings = useUntidy(selection);
  const still = useStudio(isStill);
  const asks = useAssistant((s) => !!s.status?.available || !!s.external);
  const [open, setOpen] = useState(opened);
  const [chosen, setShown] = useState(filter);
  if (!findings.length || still) return null;
  const exact = findings.filter(isExact);
  const others = findings.filter((f) => !isExact(f));
  // The choice is only there while there is something to choose.
  const shown = exact.length && others.length ? chosen : "all";
  const list = { all: findings, exact, looks: others }[shown];
  const toggle = () => setOpen((opened = !open));
  // Without an exact one there is no rest.
  const ask = () => askToTidy(tidyPrompt(selection.length, exact.length > 0));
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
          {exact.length > 0 && others.length > 0 && (
            <SegmentedControl
              label="Show"
              value={shown}
              onChange={(value) => setShown((filter = value as Filter))}
              options={[
                { value: "all", label: "All" },
                { value: "exact", label: `Exact · ${exact.length}` },
                {
                  value: "looks",
                  label: `Changes · ${others.length}`,
                },
              ]}
            />
          )}
          <div className="tidy-list" onPointerLeave={() => hover("")}>
            {kinds.map(([kind, title]) => (
              <Group
                key={kind}
                title={title}
                of={list.filter((f) => f.kind === kind)}
              />
            ))}
          </div>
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

const kinds: readonly (readonly [FindingKind, string])[] = [
  ["token", "Raw values with a token"],
  ["property", "Styles with a property"],
  ["default", "Say nothing new"],
  ["class", "Styles that a class says"],
  ["wrapper", "Containers that do nothing"],
  ["repeat", "The same in several places"],
  ["override", "Styles against the component"],
  ["condition", "Win over a rule for a width or a state"],
  ["unused", "Not used any more"],
];
function Group({ title, of }: { title: string; of: readonly Finding[] }) {
  if (!of.length) return null;
  return (
    <div role="group" aria-label={title}>
      <h4>
        {title} <span>{of.length}</span>
      </h4>
      <ul>
        {of.map((finding) => (
          <Row
            key={`${finding.layers} ${finding.property} ${finding.to}`}
            finding={finding}
          />
        ))}
      </ul>
    </div>
  );
}
const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
/** People read `lg (16)`. The quotes are for code. */
const bare = (text: string) => text.replace(/"/g, "");
function Row({ finding }: { finding: Finding }) {
  const { layers, property, has, to, worth, look, note } = finding;
  const layer = useStudio((s) => layerById(s, layers[0]));
  const text = useStudio((s) => textNear(s.model.layers, layers[0]));
  if (!layer) return null;
  const colors = typeof look === "object" && "from" in look ? look : undefined;
  // The two colors are there to see, and what nobody can apply has its reason in the note.
  const by = colors || (note && !to) ? "" : lookText(finding);
  // A wrapper has none.
  const called = property
    .split(", ")
    .map((name) => name && labelOf(name, layer))
    .join(", ");
  const goal = to && `${bare(to)}${worth ? ` (${worth})` : ""}`;
  return (
    <li>
      <button
        type="button"
        data-nox-focus-ring=""
        title="Select it"
        onPointerEnter={() => hover(layer.id)}
        onFocus={() => hover(layer.id)}
        onBlur={() => hover("")}
        onClick={() => {
          selectNear(layer.id);
          reveal(layer.id);
        }}
      >
        <span className="tidy-layer">
          <b>{nameOfLayer(layer)}</b>
          {text && <span>{text}</span>}
          {layers.length > 1 && <em>and {layers.length - 1} more</em>}
        </span>
        <span className="tidy-change">
          {called && <span>{called}</span>}
          {colors && <i style={{ background: colors.from }} />}
          <code>{bare(has)}</code>
          {goal && <span aria-label="becomes">→</span>}
          {colors && <i style={{ background: colors.to }} />}
          {goal && <code>{goal}</code>}
        </span>
        {(by || note) && (
          <small>{sentence([by, note].filter(Boolean).join(". "))}</small>
        )}
      </button>
    </li>
  );
}
