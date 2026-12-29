import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button, SegmentedControl } from "@lesomnus/nox";
import { askToTidy, useAssistant } from "../agent/state";
import { openPrompt, tidyPrompt } from "../agent/tidy";
import { dom } from "../canvas/dom";
import {
  distinct,
  showProblem,
  useLayoutProblems,
  type LayoutProblem,
} from "../canvas/layout-problems";
import { useUntidyNow } from "../canvas/untidy";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import {
  consented,
  hover,
  isStill,
  layerById,
  nameOfLayer,
  run,
  selectAll,
  selectNear,
  useStudio,
} from "../state/store";
import {
  commandsOf,
  findingsIn,
  isExact,
  isOpen,
  isReady,
  lookText,
  optionsOf,
  textNear,
  titles,
  type Finding,
  type FindingKind,
} from "../state/tidy";
import { labelOf } from "./sections";
import "./tidy.css";

/** Applies findings of a version as one step in the history. Returns whether that worked. */
function applyAll(findings: readonly Finding[], at: string, one?: string) {
  const ids = [...new Set(findings.flatMap((f) => f.layers))];
  const count = findings.length;
  const summary = `Tidy ${one || (count === 1 ? "1 value" : `${count} values`)}`;
  return consented(
    ids,
    findings.some((f) => f.kind === "wrapper"),
    summary,
    () => run(commandsOf(findings), { at, summary }),
  );
}

/** What the rows can do. */
type Acts = {
  apply(findings: readonly Finding[], from: Element, one?: string): void;
  /** Not there without an assistant. */
  ask?(prompt: string, layers?: readonly string[]): void;
  selected: number;
};

// It stays open while the selection moves from one layer to the next.
let opened = false;
type Filter = "all" | "exact" | "looks";
let filter: Filter = "all";
/** What is untidy about the selected layers or the screen, and the ways to tidy up. */
export function Tidy({ selection }: { selection: readonly string[] }) {
  const { findings, revision } = useUntidyNow(selection);
  const layers = useStudio((s) => s.model.layers);
  const compares = useStudio((s) => s.frames.length > 1 && !s.frameStates);
  const wrong = useLayoutProblems();
  const problems = compares
    ? findingsIn(distinct(wrong), layers, selection)
    : [];
  const still = useStudio(isStill);
  const asks = useAssistant((s) => !!s.status?.available || !!s.external);
  const [open, setOpen] = useState(opened);
  const [chosen, setShown] = useState(filter);
  const section = useRef<HTMLElement>(null);
  /** The row to go to once a version without the applied one is there. */
  const next = useRef<{ index: number; at: string }>(undefined);
  useEffect(() => {
    const to = next.current;
    if (!to || to.at === revision) return;
    next.current = undefined;
    // The person went on somewhere else meanwhile.
    const { activeElement } = document;
    if (
      activeElement !== document.body &&
      !section.current?.contains(activeElement)
    )
      return;
    const rows = rowsIn(section.current);
    const row = rows[Math.min(to.index, rows.length - 1)];
    (row ?? dom.viewport)?.focus();
  });
  const count = findings.length + problems.length;
  if (!count || still) return null;
  const exact = findings.filter(isExact);
  const others = findings.filter((f) => !isExact(f));
  // The choice is only there while there is something to choose.
  const shown = exact.length && others.length ? chosen : "all";
  const list = { all: findings, exact, looks: others }[shown];
  const toggle = () => setOpen((opened = !open));
  // Without an exact one there is no rest.
  const ask = () => askToTidy(tidyPrompt(selection.length, exact.length > 0));
  const acts: Acts = {
    selected: selection.length,
    apply(findings, from, one) {
      // The same key again, before the screen shows the first one.
      if (next.current?.at === revision) return;
      const row = (from.closest("li") ?? from.closest("[role=group]"))!;
      const index = rowsIn(section.current).indexOf(rowsIn(row)[0]);
      const to = (next.current = { index, at: revision });
      const forget = () => {
        if (next.current === to) next.current = undefined;
      };
      applyAll(findings, revision, one).then(
        (done) => done || forget(),
        forget,
      );
    },
    ...(asks && {
      ask(prompt, layers) {
        // The request is about them, and may change them.
        if (layers) selectAll(layers);
        void askToTidy(prompt);
      },
    }),
  };
  return (
    <section ref={section} className="inspector-section tidy" aria-label="Tidy">
      <button
        type="button"
        className="tidy-toggle"
        data-nox-focus-ring=""
        aria-expanded={open}
        title="Values that the project has a better place for"
        onClick={toggle}
      >
        <Glyph name="tidy" size={14} />
        Tidy · {count}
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
            {shown === "all" && <Widths of={problems} acts={acts} />}
            {(Object.keys(titles) as FindingKind[]).map((kind) => (
              <Group
                key={kind}
                kind={kind}
                of={list.filter((f) => f.kind === kind)}
                acts={acts}
              />
            ))}
          </div>
          {findings.length > 0 && (
            <div className="tidy-actions">
              {exact.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void applyAll(exact, revision)}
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
          )}
        </>
      )}
    </section>
  );
}
const rowsIn = (node: Element | null) => [
  ...(node?.querySelectorAll<HTMLElement>(".tidy-row") ?? []),
];

function Group({
  kind,
  of,
  acts,
}: {
  kind: FindingKind;
  of: readonly Finding[];
  acts: Acts;
}) {
  if (!of.length) return null;
  const title = titles[kind];
  const ready = of.filter(isReady);
  const open = of.filter(isOpen);
  const looks = ready.filter((f) => !isExact(f)).length;
  return (
    <div role="group" aria-label={title}>
      <h4>
        {title} <span>{of.length}</span>
        {ready.length > 1 && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Apply ${ready.length} in ${title}`}
            title={
              looks
                ? `Applies what the rows say. ${looks} of them ${looks === 1 ? "changes" : "change"} the look.`
                : "The screen stays as it is."
            }
            onClick={(e) => acts.apply(ready, e.currentTarget)}
          >
            {ready.length === of.length
              ? "Apply all"
              : `Apply ${ready.length} of ${of.length}`}
          </button>
        )}
        {acts.ask && open.length > 1 && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Ask the assistant about ${title}`}
            onClick={() => acts.ask!(openPrompt(acts.selected, kind))}
          >
            Ask the assistant
          </button>
        )}
      </h4>
      <ul>
        {of.map((finding) => (
          <Row
            key={`${finding.layers} ${finding.property} ${finding.to}`}
            finding={finding}
            acts={acts}
          />
        ))}
      </ul>
    </div>
  );
}
const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
/** People read `lg (16)`. The quotes are for code. */
const bare = (text: string) => text.replace(/"/g, "");
const goalOf = ({ to, worth }: { to?: string; worth?: string }) =>
  to && `${bare(to)}${worth ? ` (${worth})` : ""}`;
function Row({ finding, acts }: { finding: Finding; acts: Acts }) {
  const { kind, layers, property, has, to, look, note } = finding;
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
  const goal = goalOf(finding);
  const options = optionsOf(finding);
  const ready = isReady(finding);
  const name = nameOfLayer(layer);
  // For whoever hears the button without the row.
  const about = `${called ? `${called} of ` : ""}${name}${text ? ` ${text}` : ""}`;
  const one = `${called ? `${called.toLowerCase()} on ` : ""}${name}`;
  const enter = (e: KeyboardEvent<HTMLButtonElement>) => {
    const { key, repeat, ctrlKey, metaKey, altKey, shiftKey } = e;
    if (key !== "Enter" || ctrlKey || metaKey || altKey || shiftKey) return;
    if (!ready && !options.length) return;
    e.preventDefault();
    if (repeat) return;
    if (ready) return acts.apply([finding], e.currentTarget, one);
    e.currentTarget
      .closest("li")!
      .querySelector<HTMLElement>(".tidy-act")
      ?.focus();
  };
  return (
    <li>
      <button
        type="button"
        className="tidy-row"
        data-nox-focus-ring=""
        title={
          ready
            ? "Select it. Enter applies it."
            : options.length
              ? "Select it. Enter goes to the choices."
              : "Select it"
        }
        onPointerEnter={() => hover(layer.id)}
        onFocus={() => hover(layer.id)}
        onBlur={() => hover("")}
        onKeyDown={enter}
        onClick={() => {
          selectNear(layer.id);
          reveal(layer.id);
        }}
      >
        <span className="tidy-layer">
          <b>{name}</b>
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
      <span className="tidy-acts">
        {ready && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Apply to ${about}`}
            onClick={(e) => acts.apply([finding], e.currentTarget, one)}
          >
            Apply
          </button>
        )}
        {options.map((option) => {
          const label = goalOf(option);
          return (
            <button
              key={option.to}
              type="button"
              className="tidy-act"
              data-nox-focus-ring=""
              aria-label={`${label} for ${about}`}
              onClick={(e) => {
                const taken = { ...finding, commands: option.commands };
                acts.apply([taken], e.currentTarget, one);
              }}
            >
              {label}
            </button>
          );
        })}
        {acts.ask && isOpen(finding) && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Ask the assistant about ${about}`}
            onClick={() =>
              acts.ask!(openPrompt(layers.length, kind, finding), layers)
            }
          >
            Ask the assistant
          </button>
        )}
      </span>
    </li>
  );
}

/** What breaks or does not fit at the widths that are next to each other. */
function Widths({ of, acts }: { of: readonly LayoutProblem[]; acts: Acts }) {
  if (!of.length) return null;
  const title = "Does not fit at a width";
  const ask = (problems: readonly LayoutProblem[]) =>
    acts.ask!(`Fix the layout. ${problems.map((p) => p.message).join(" ")}`, [
      ...new Set(problems.flatMap((p) => p.layers)),
    ]);
  return (
    <div role="group" aria-label={title}>
      <h4>
        {title} <span>{of.length}</span>
        {acts.ask && of.length > 1 && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Ask the assistant about ${title}`}
            onClick={() => ask(of)}
          >
            Ask the assistant
          </button>
        )}
      </h4>
      <ul>
        {of.map((problem) => (
          <WidthRow
            key={`${problem.kind} ${problem.layers} ${problem.width}`}
            problem={problem}
            ask={acts.ask && (() => ask([problem]))}
          />
        ))}
      </ul>
    </div>
  );
}
function WidthRow({
  problem,
  ask,
}: {
  problem: LayoutProblem;
  ask?: () => void;
}) {
  const [id] = problem.layers;
  const layer = useStudio((s) => layerById(s, id));
  if (!layer) return null;
  return (
    <li>
      <button
        type="button"
        className="tidy-row"
        data-nox-focus-ring=""
        title="Select it in that frame"
        onPointerEnter={() => hover(id)}
        onFocus={() => hover(id)}
        onBlur={() => hover("")}
        onClick={() => showProblem(problem)}
      >
        <span className="tidy-layer">
          <b>{nameOfLayer(layer)}</b>
        </span>
        <small>{problem.message}</small>
      </button>
      <span className="tidy-acts">
        {ask && (
          <button
            type="button"
            className="tidy-act"
            data-nox-focus-ring=""
            aria-label={`Ask the assistant: ${problem.message}`}
            onClick={ask}
          >
            Ask the assistant
          </button>
        )}
      </span>
    </li>
  );
}
