import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, ValueMenu } from "@lesomnus/nox";
import type { Layer, Property } from "../../../../tooling/catalog";
import type { OutlineSymbol } from "../client";
import { CodeReview } from "../code/code-review";
import { showCode } from "../code/reveal";
import { useRoutes } from "../state/routes";
import {
  getSession,
  getState,
  isStill,
  layersOf,
  nameOf,
  runCode,
  setProps,
  setState,
  useStudio,
} from "../state/store";
import { intendedStates, intendState } from "../state/shared-states";
import {
  addState,
  clickName,
  clicksOf,
  disconnect,
  flagsAround,
  hrefProblem,
  interactionOf,
  isAddress,
  isLink,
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

/** The handlers that `Wiring` is about, which have no place among the other properties then. */
export const handledHere = (layer: Layer, source: string) =>
  needsState(layer) || wiredTo(layer, source) ? [] : clicksOf(layer);

/** What a layer does in the running screen, and how to change that without writing code. */
export function Wiring({ layer }: { layer: Layer }) {
  const source = useStudio((s) => s.source);
  if (needsState(layer)) return <State layer={layer} />;
  if (wiredTo(layer, source)) return <SharedState layer={layer} />;
  const events = handledHere(layer, source);
  const addresses = layer.fields.filter((f) => isAddress(layer, f));
  if (!events.length && !addresses.length) return null;
  return (
    <section className="inspector-section" aria-label="Interaction">
      <h3>Interaction</h3>
      {events.length > 0 && <Interactions layer={layer} events={events} />}
      {addresses.map((field) => (
        <Goes key={field.name} layer={layer} field={field} />
      ))}
    </section>
  );
}

/** Where a click goes by a property of the element, with the screens to choose from. */
function Goes({ layer, field }: { layer: Layer; field: Property }) {
  const { name, value, locked } = field;
  return (
    <>
      {(value !== undefined || locked) && (
        <p className="inspector-hint">
          A click {clicksOf(layer).length > 0 && "also "}goes to the address in{" "}
          <code>{name}</code>.
        </p>
      )}
      {!locked && (
        <ScreenMenu
          path={String(value ?? "")}
          choose={(path) => void setProps(layer.id, { [name]: path })}
        />
      )}
    </>
  );
}

/** An edit for the version whose layers it names. */
type Planned = Edit & { at: string };
const planned = (edit: Edit): Planned => ({
  ...edit,
  at: getState().model.revision,
});
/** Tells whether it was sent. Otherwise somebody else has the file, and the plan stays. */
function apply({ commands, summary, at }: Planned) {
  const sent = !isStill(getState());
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

function Interactions({ layer, events }: { layer: Layer; events: string[] }) {
  const symbols = useOutline();
  return events.map((event) => (
    <Interaction key={event} {...{ layer, event, symbols }} />
  ));
}

function Interaction({
  layer,
  event,
  symbols,
}: {
  layer: Layer;
  event: string;
  symbols?: OutlineSymbol[];
}) {
  const layers = useStudio(layersOf);
  const source = useStudio((s) => s.source);
  const words = clickName(event);
  const label = words[0].toUpperCase() + words.slice(1);
  const [edit, plan] = useState<Planned>();
  const setEdit = (next?: Edit) => plan(next && planned(next));
  const [typing, setTyping] = useState(false);
  const flags = flagsAround(symbols ?? [], source, layer);
  const now = interactionOf(layer, layers, flags, event);
  const targets = targetsOf(layer, layers, flags, source, event);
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
    // A link has a property for that, which also works in a new tab.
    ...(isLink(layer) ? [] : [{ value: "navigate", label: "Go to a page…" }]),
  ];
  if (!options.some((o) => o.value === current))
    options.push({
      value: current,
      label:
        now.kind === "on" || now.kind === "off"
          ? `Turn ${now.kind} ${now.state}`
          : now.kind === "navigate"
            ? "Go to a page…"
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
          ? disconnect(layer, event)
          : targets.find((t) => t.value === value)?.wiring,
    );
  };
  return (
    <>
      <Row label={label}>
        <ValueMenu
          label={label}
          variant="compact"
          value={typing ? "navigate" : current}
          options={options}
          choose={choose}
        />
      </Row>
      {(typing || now.kind === "navigate") && !edit && (
        <Address
          href={href}
          onSubmit={(next) => setEdit(navigate(layer, next, event))}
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
    </>
  );
}

/** The screens of the app, for an address that nobody has to know. */
function ScreenMenu({
  path,
  choose,
}: {
  path: string;
  choose: (path: string) => void;
}) {
  const routes = useRoutes(true);
  if (!routes?.length) return null;
  const isKnown = routes.some((r) => r.path === path);
  return (
    <Row label="Screen">
      <ValueMenu
        label="Screen to go to"
        variant="compact"
        value={isKnown ? path : ""}
        display={isKnown ? undefined : "Choose…"}
        options={routes.map(({ path, file }) => ({
          value: path,
          label: nameOf(file).replace(/\.tsx$/, ""),
          description: path,
          searchText: `${file} ${path}`,
        }))}
        choose={choose}
      />
    </Row>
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
  const input = useRef<HTMLInputElement>(null);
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
      <ScreenMenu
        path={text}
        choose={(path) => {
          setText(path);
          setProblem(undefined);
          input.current?.focus();
        }}
      />
      <Row label="Address">
        <input
          ref={input}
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
