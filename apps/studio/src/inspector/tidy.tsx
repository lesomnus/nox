import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Button, SegmentedControl } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import { askToTidy, useAssistant } from "../agent/state";
import { openPrompt, tidyPrompt } from "../agent/tidy";
import {
  distinct,
  showProblem,
  useLayoutProblems,
  type LayoutProblem,
} from "../canvas/layout-problems";
import { useUntidyNow, whileApplied } from "../canvas/untidy";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import {
  consented,
  getSession,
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

/**
 * Applies findings of a version as one step in the history. Returns whether that worked. The list
 * goes on without them as soon as it is agreed.
 */
function applyAll(
  findings: readonly Finding[],
  at: string,
  one?: string,
  agreed = () => {},
) {
  const ids = [...new Set(findings.flatMap((f) => f.layers))];
  const count = findings.length;
  const summary = `Tidy ${one || (count === 1 ? "1 value" : `${count} values`)}`;
  return consented(
    ids,
    findings.some((f) => f.kind === "wrapper"),
    summary,
    () => {
      const saving = run(commandsOf(findings), { at, summary });
      agreed();
      return whileApplied(findings, at, saving);
    },
  );
}

/** What the rows can do. */
type Acts = {
  apply(findings: readonly Finding[], from: Element, one?: string): void;
  /** Not there without an assistant. */
  ask?(prompt: string, layers?: readonly string[]): void;
  /** Selects the layer of a row. */
  show(id: string): void;
  selected: number;
};

// It stays open while the selection moves from one layer to the next.
let opened = false;
type Filter = "all" | "exact" | "looks";
let filter: Filter = "all";
/** What is untidy about the selected layers or the screen, and the ways to tidy up. */
export function Tidy({ selection }: { selection: readonly string[] }) {
  const { findings, layers, revision } = useUntidyNow(selection);
  const current = useStudio((s) => s.model.layers);
  const compares = useStudio((s) => s.frames.length > 1 && !s.frameStates);
  const wrong = useLayoutProblems();
  const problems = compares
    ? findingsIn(distinct(wrong), current, selection)
    : [];
  const still = useStudio(isStill);
  const asks = useAssistant((s) => !!s.status?.available || !!s.external);
  const [open, setOpen] = useState(opened);
  const [chosen, setShown] = useState(filter);
  const section = useRef<HTMLElement>(null);
  /** The row to go to once the list is there without the applied one. */
  const next = useRef<{ index: number; before: readonly Finding[] }>(undefined);
  /** An edit that somebody may still have to agree to. */
  const asked = useRef(false);
  const { held, ...keeping } = useKeptFocus(section);
  useEffect(() => {
    const to = next.current;
    if (!to || to.before === findings) return;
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
    row?.focus();
  });
  const acts = useSteady({
    selected: selection.length,
    apply(ones, from, one) {
      // The same key again, before the list is there without the first one.
      if (still || asked.current || next.current) return;
      const row = (from.closest("li") ?? from.closest("[role=group]"))!;
      const index = rowsIn(section.current).indexOf(rowsIn(row)[0]);
      asked.current = true;
      const settled = () => void (asked.current = false);
      applyAll(ones, revision, one, () => {
        next.current = { index, before: findings };
        settled();
      }).then(settled, settled);
    },
    show(id) {
      // The canvas can have a later version than the list.
      const now = getSession().resolve(id, revision) ?? id;
      selectNear(now);
      reveal(now);
    },
    ...(asks && {
      ask(prompt, layers) {
        // The request is about them, and may change them.
        if (layers) selectAll(layers);
        void askToTidy(prompt);
      },
    }),
  });
  const count = findings.length + problems.length;
  // Whoever has the keyboard in it goes on pressing keys, which must not reach the layers.
  if ((!count || still) && !held) return null;
  if (!count)
    return (
      <section
        {...keeping}
        ref={section}
        className="inspector-section tidy"
        aria-label="Tidy"
        tabIndex={-1}
      >
        <p role="status">Nothing is left to tidy up.</p>
      </section>
    );
  const exact = findings.filter(isExact);
  const others = findings.filter((f) => !isExact(f));
  // The choice is only there while there is something to choose.
  const shown = exact.length && others.length ? chosen : "all";
  const list = { all: findings, exact, looks: others }[shown];
  const toggle = () => setOpen((opened = !open));
  // Without an exact one there is no rest.
  const ask = () => askToTidy(tidyPrompt(selection.length, exact.length > 0));
  return (
    <section
      {...keeping}
      ref={section}
      className="inspector-section tidy"
      aria-label="Tidy"
    >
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
                layers={layers}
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
                  onClick={() => still || void applyAll(exact, revision)}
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
/**
 * Keeps the keyboard in the list while an edit makes a new one of it. The element that had it can be
 * gone with its row, and the page would get the next keys, which change layers there.
 */
function useKeptFocus(section: { readonly current: HTMLElement | null }) {
  const [held, setHeld] = useState(false);
  const last = useRef<{ row?: string; index: number; button: string }>(
    undefined,
  );
  useLayoutEffect(() => {
    const { current } = section;
    if (!last.current || !current || document.activeElement !== document.body)
      return;
    const { row, index, button } = last.current;
    const rows = rowsIn(current);
    const same = rows.find((r) => r.closest("li")!.dataset.row === row);
    const named = [
      ...((row ? same?.closest("li") : current)?.querySelectorAll("button") ??
        []),
    ].find((b) => nameOf(b) === button);
    const to =
      named ??
      same ??
      rows[Math.min(index, rows.length - 1)] ??
      current.querySelector("button") ??
      current;
    to.focus({ preventScroll: to === current });
  });
  return {
    held,
    onFocus({ target }: { target: Element }) {
      const item = target.closest("li");
      const own = item?.querySelector(".tidy-row");
      last.current = {
        row: item?.dataset.row,
        index: Math.max(0, rowsIn(section.current).indexOf(own as HTMLElement)),
        button: nameOf(target),
      };
      setHeld(true);
    },
    onBlur({ target }: { target: Element }) {
      // One that is taken away has not been left.
      setTimeout(() => {
        const { activeElement } = document;
        if (!target.isConnected && activeElement === document.body) return;
        if (section.current?.contains(activeElement)) return;
        last.current = undefined;
        setHeld(false);
      });
    },
  };
}
/** The same object as long as nothing but its functions change, which always are the latest ones. */
function useSteady(now: Acts): Acts {
  const latest = useRef(now);
  useLayoutEffect(() => void (latest.current = now));
  const { selected } = now;
  const asks = !!now.ask;
  return useMemo(
    () => ({
      selected,
      apply: (...given) => latest.current.apply(...given),
      show: (id) => latest.current.show(id),
      ...(asks && { ask: (...given) => latest.current.ask?.(...given) }),
    }),
    [selected, asks],
  );
}
/** What a button is called, however many there are of something by now. */
const nameOf = (button: Element) =>
  (button.getAttribute("aria-label") ?? button.textContent ?? "").replace(
    /\d+/g,
    "",
  );
const rowsIn = (node: Element | null) => [
  ...(node?.querySelectorAll<HTMLElement>(".tidy-row") ?? []),
];

function Group({
  kind,
  of,
  layers,
  acts,
}: {
  kind: FindingKind;
  of: readonly Finding[];
  layers: readonly Layer[];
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
            id={`${kind} ${finding.layers} ${finding.property}`}
            finding={finding}
            {...nearOf(layers, finding.layers[0])}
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
const known = new WeakMap<
  readonly Layer[],
  Map<string, { layer?: Layer; text: string }>
>();
/** A layer and the text that tells it from others. A large screen has hundreds of rows. */
function nearOf(layers: readonly Layer[], id: string) {
  let all = known.get(layers);
  if (!all) known.set(layers, (all = new Map()));
  let near = all.get(id);
  if (!near)
    all.set(
      id,
      (near = {
        layer: layers.find((l) => l.id === id),
        text: textNear(layers, id),
      }),
    );
  return near;
}
/** Each version has new objects, and most of them say what the ones before said. */
const saysTheSame = (a: RowProps, b: RowProps) =>
  a.acts === b.acts &&
  a.text === b.text &&
  a.layer?.name === b.layer?.name &&
  !!a.layer === !!b.layer &&
  (!a.layer || nameOfLayer(a.layer) === nameOfLayer(b.layer!)) &&
  (a.finding === b.finding ||
    JSON.stringify(a.finding) === JSON.stringify(b.finding));
type RowProps = {
  id: string;
  finding: Finding;
  layer?: Layer;
  text: string;
  acts: Acts;
};
const Row = memo(function Row({ id, finding, layer, text, acts }: RowProps) {
  const { kind, layers, property, has, to, look, note } = finding;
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
    <li data-row={id}>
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
        onClick={() => acts.show(layer.id)}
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
}, saysTheSame);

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
    <li data-row={`${problem.kind} ${id} ${problem.width}`}>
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
