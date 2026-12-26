import { useEffect, useState, type FormEvent } from "react";
import { Button, ValueMenu } from "@lesomnus/nox";
import type { Layer } from "../../../../tooling/catalog";
import type { OutlineSymbol } from "../client";
import { CodeReview } from "../code/code-review";
import { showCode } from "../code/reveal";
import {
  getSession,
  getState,
  isLocked,
  layersOf,
  runCode,
  setState,
  useStudio,
} from "../state/store";
import { intendedStates, intendState } from "../state/shared-states";
import {
  addState,
  disconnect,
  flagsAround,
  hrefProblem,
  interactionOf,
  navigate,
  needsState,
  separate,
  sharesWith,
  statesFor,
  targetsOf,
  titleOf,
  wiredTo,
  type Wiring as Edit,
} from "../state/wiring";
import { Row } from "./fields";

/** What a layer does in the running screen, and how to change that without writing code. */
export function Wiring({ layer }: { layer: Layer }) {
  const source = useStudio((s) => s.source);
  if (needsState(layer)) return <State layer={layer} />;
  if (wiredTo(layer, source)) return <SharedState layer={layer} />;
  if (layer.name === "Button" && !layer.local && !layer.external)
    return <Interaction layer={layer} />;
  return null;
}

/** An edit for the version whose layers it names. */
type Planned = Edit & { at: string };
const planned = (edit: Edit): Planned => ({
  ...edit,
  at: getState().model.revision,
});
/** Tells whether it was sent. Otherwise somebody else has the file, and the plan stays. */
function apply({ commands, summary, at }: Planned) {
  const sent = !isLocked(getState());
  void runCode(commands, summary, at);
  return sent;
}

function State({ layer }: { layer: Layer }) {
  const source = useStudio((s) => s.source);
  const [open, setOpen] = useState(false);
  const layers = useStudio(layersOf);
  const edit = addState(layer, source, layers);
  const overlay = layer.name === "Dialog" || layer.name === "Drawer";
  return (
    <section className="inspector-section" aria-label="State">
      <h3>State</h3>
      <p className="inspector-hint">
        {overlay
          ? "Nothing opens this yet. Give it a state, or pick it as the interaction of a button."
          : "Nothing changes when somebody uses this. Give it a state."}
      </p>
      {open ? (
        <CodeReview
          lines={edit.lines}
          onCancel={() => setOpen(false)}
          onApply={() => {
            if (apply(planned(edit))) setOpen(false);
          }}
        />
      ) : (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Add state
        </Button>
      )}
    </section>
  );
}

const own = "\0own";
/** Which state a control has, and whether others change with it. */
function SharedState({ layer }: { layer: Layer }) {
  const source = useStudio((s) => s.source);
  const layers = useStudio(layersOf);
  const file = useStudio((s) => s.model.file);
  // Read again when somebody says so.
  const [, answered] = useState(0);
  const { name } = wiredTo(layer, source)!;
  const others = sharesWith(layer, layers, source);
  const states = statesFor(layer, layers, source);
  const intended = intendedStates(file).includes(name);
  const keep = (name: string) => {
    intendState(file, name);
    answered((n) => n + 1);
    // The issues are counted anew.
    setState({});
  };
  const choose = (value: string) => {
    if (value === name) return;
    const state = states.find((s) => s.name === value);
    if (state) keep(value);
    void apply(planned(state?.wiring ?? separate(layer, source)));
  };
  return (
    <section className="inspector-section" aria-label="State">
      <h3>State</h3>
      <Row label="State">
        <ValueMenu
          label="State"
          value={name}
          options={[
            ...(states.some((s) => s.name === name)
              ? []
              : [{ value: name, label: name }]),
            ...states.map(({ name: value, users }) => ({
              value,
              label: value,
              description: `${value === name ? "Shared" : "Share it"} with ${users}`,
            })),
            ...(others.length
              ? [{ value: own, label: "A state of its own" }]
              : []),
          ]}
          choose={choose}
        />
      </Row>
      {others.length > 0 && (
        <p className="inspector-hint">
          It changes together with{" "}
          {others.map((l) => titleOf(l, layers)).join(", ")}.
        </p>
      )}
      {others.length > 0 && !intended && (
        <div className="shared-actions">
          <Button type="button" variant="outline" onClick={() => choose(own)}>
            Give it its own
          </Button>
          <Button type="button" variant="toolbar" onClick={() => keep(name)}>
            Keep it shared
          </Button>
        </div>
      )}
    </section>
  );
}

/** The parts of the file, of the version on the canvas. */
function useOutline() {
  const source = useStudio((s) => s.source);
  const [outline, setOutline] = useState<{
    source: string;
    symbols: OutlineSymbol[];
  }>();
  useEffect(() => {
    let active = true;
    const { client, document } = getSession();
    client
      .call("document.outline", { document })
      .then(
        ({ outline: { symbols } }) => active && setOutline({ source, symbols }),
      )
      .catch(() => {});
    return () => void (active = false);
  }, [source]);
  return outline?.source === source ? outline.symbols : undefined;
}

function Interaction({ layer }: { layer: Layer }) {
  const layers = useStudio(layersOf);
  const source = useStudio((s) => s.source);
  const symbols = useOutline();
  const [edit, plan] = useState<Planned>();
  const setEdit = (next?: Edit) => plan(next && planned(next));
  const [typing, setTyping] = useState(false);
  const flags = flagsAround(symbols ?? [], source, layer);
  const now = interactionOf(layer, layers, flags);
  const targets = targetsOf(layer, layers, flags, source);
  const href = now.kind === "navigate" ? now.href : "";
  // What a layer or a state is called in the menu.
  const current =
    now.kind === "none"
      ? "none"
      : now.kind === "open"
        ? `open:${now.layer.id}`
        : now.kind === "navigate"
          ? "navigate"
          : now.kind === "custom"
            ? "custom"
            : `${now.kind}:${now.state}`;
  const options = [
    { value: "none", label: "Nothing" },
    ...targets.map(({ value, label, problem }) => ({
      value,
      label,
      ...(problem && { description: problem, disabled: true }),
    })),
    { value: "navigate", label: "Go to a page…" },
  ];
  if (!options.some((o) => o.value === current))
    options.push({
      value: current,
      label:
        now.kind === "on" || now.kind === "off"
          ? `Turn ${now.kind} ${now.state}`
          : symbols
            ? "Custom code"
            : "…",
    });
  const choose = (value: string) => {
    setTyping(value === "navigate");
    setEdit(
      value === current || value === "navigate"
        ? undefined
        : value === "none"
          ? disconnect(layer)
          : targets.find((t) => t.value === value)?.wiring,
    );
  };
  return (
    <section className="inspector-section" aria-label="Interaction">
      <h3>Interaction</h3>
      <Row label="On click">
        <ValueMenu
          label="On click"
          variant="compact"
          value={typing ? "navigate" : current}
          options={options}
          choose={choose}
        />
      </Row>
      {(typing || now.kind === "navigate") && !edit && (
        <Address
          href={href}
          onSubmit={(next) => setEdit(navigate(layer, next))}
        />
      )}
      {now.kind === "custom" && symbols && !edit && !typing && (
        <p className="inspector-hint">
          This runs code of the app.{" "}
          <button
            type="button"
            className="inspector-link"
            data-nox-focus-ring=""
            onClick={() => showCode(layer.line)}
          >
            Show in Code
          </button>
        </p>
      )}
      {edit && (
        <CodeReview
          lines={edit.lines}
          onCancel={() => {
            setEdit(undefined);
            setTyping(false);
          }}
          onApply={() => {
            if (!apply(edit)) return;
            setEdit(undefined);
            setTyping(false);
          }}
        />
      )}
    </section>
  );
}

function Address({
  href,
  onSubmit,
}: {
  href: string;
  onSubmit: (href: string) => void;
}) {
  // What somebody else writes meanwhile does not replace what is being typed.
  const [typed, setText] = useState<string>();
  const text = typed ?? href;
  const [problem, setProblem] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = text.trim();
    const wrong = hrefProblem(next);
    setProblem(wrong);
    if (wrong) return;
    if (next !== href) onSubmit(next);
    setText(undefined);
  };
  return (
    <form onSubmit={submit} className="address">
      <Row label="Address">
        <input
          type="text"
          aria-label="Address"
          aria-invalid={!!problem || undefined}
          placeholder="/orders"
          spellCheck={false}
          autoFocus={!href}
          data-idle={typed === undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(undefined);
          }}
        />
        <Button type="submit" variant="outline" disabled={text.trim() === href}>
          Set
        </Button>
      </Row>
      {problem && (
        <p role="alert" className="field-reason">
          {problem}
        </p>
      )}
    </form>
  );
}
