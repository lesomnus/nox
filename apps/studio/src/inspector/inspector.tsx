import { Advice } from "./advice";
import { PageView } from "./page-view";
import { Place } from "./place";
import { Fragment, memo, useMemo, useState } from "react";
import { ActionMenu, Button, ScrollArea } from "@lesomnus/nox";
import { AddIcon, MoreIcon } from "@lesomnus/nox/icons/semantic";
import { nameAttribute, type Layer } from "../../../../tooling/catalog";
import { insertTarget } from "../canvas/edits";
import { tableActions } from "../state/table";
import { menuActions } from "../state/actions";
import { nodeOf, rectOf, useMeasured } from "../canvas/dom";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { iconOf } from "../layers/row";
import {
  activeLayer,
  askProperty,
  lockedBy,
  isRemovable,
  layerNow,
  layersOf,
  nameOf,
  nameOfLayer,
  openInsert,
  retagLayers,
  selectNear,
  setMode,
  setState,
  shownPreview,
  unsaved,
  useStudio,
  whyFixed,
  withPending,
  potentialLayers,
} from "../state/store";
import { ownOf } from "../state/app";
import { canExpose } from "../state/expose";
import { statesOf } from "../state/preview-states";
import { isRun, runsOf } from "../state/runs";
import { canBecome, kindsFor } from "../state/nesting";
import { isMixed, mergeLayers } from "./merge";
import { pathTo } from "../state/tree";
import { walk } from "./walk";
import { handledHere, Wiring } from "./wiring";
import { FrameWidth } from "../toolbar/frame-width";
import { Appearance, isAppearance } from "./appearance";
import { AutoLayout } from "./auto-layout";
import {
  inheritedFor,
  inheritedOf,
  layoutOf,
  mergeInherited,
  type Inherited,
} from "./computed";
import { MixedContent } from "./content";
import { Editable, Field, NumberField, usePreviewCleanup } from "./fields";
import { hasSides, isPadding, Padding } from "./padding";
import { isStyled, paddingProps } from "../state/padding";
import { BareClasses, StyleSheets } from "./sheet";
import { useClassValues } from "../state/class-values";
import { NewValues } from "./new-values";
import { Tidy } from "./tidy";
import {
  isIdle,
  isRare,
  labelOf,
  sectionOf,
  sections,
  type SectionName,
} from "./sections";
import { AppliesTo } from "./responsive";
import { InstanceBadge, SharedBadge } from "./shared";
import "./inspector.css";

export function Inspector() {
  const active = useStudio(activeLayer);
  const pick = useStudio((s) => s.pick);
  const selection = useStudio((s) => s.selection);
  const layers = useStudio(layersOf);
  const chosen = useMemo(
    () => layers.filter((l) => selection.includes(l.id)),
    [layers, selection],
  );
  const design = useStudio((s) => s.mode === "design");
  // Stays open while the selection moves, to edit the same thing on many layers.
  const [more, setMore] = useState<readonly SectionName[]>([]);
  const toggle = (name: SectionName) =>
    setMore(
      more.includes(name) ? more.filter((n) => n !== name) : [...more, name],
    );
  return (
    <ScrollArea
      scrollbarLabel="Scroll properties"
      className="inspector"
      onKeyDown={walk}
    >
      {!design ? (
        <div className="inspector-note">
          <p>
            You are using the running screen. Clicks and typing go to the app.
          </p>
          <Button
            type="button"
            variant="solid"
            onClick={() => setMode("design")}
          >
            Back to Design
          </Button>
        </div>
      ) : active ? (
        <Properties
          // The same layers can get other IDs while something is typed.
          key={`${pick} ${chosen.map((l) => l.name)}`}
          chosen={chosen}
          more={more}
          onMore={toggle}
        />
      ) : (
        <ScreenProperties />
      )}
    </ScrollArea>
  );
}

const nothing: readonly string[] = [];
function ScreenProperties() {
  const { file, layers } = useStudio((s) => s.model);
  const component = useStudio((s) => s.component);
  const states = useStudio(statesOf);
  const shown = useStudio(shownPreview);
  const what = component ? "component" : "screen";
  return (
    <>
      <header className="inspector-title">
        <Glyph name={component ? "Layer" : "frame"} />
        <h2 title={file}>{component ?? nameOf(file)}</h2>
        <small>
          {layers.length} {layers.length === 1 ? "layer" : "layers"}
        </small>
      </header>
      <PageView />
      <Tidy selection={nothing} />
      <section className="inspector-section" aria-label="Frame">
        <h3>Frame width</h3>
        <FrameWidth />
        <p className="inspector-hint">
          Change the width, or drag the frame's right edge, to test how the
          screen responds. The file stays the same.
        </p>
      </section>
      <Place />
      <section className="inspector-section" aria-label="Preview states">
        <h3>Preview states</h3>
        <Button
          type="button"
          variant="outline"
          onClick={() => setState({ dialog: "states" })}
        >
          {states.length ? "Edit preview states…" : "Add a preview state…"}
        </Button>
        <p className="inspector-hint">
          {shown
            ? `The canvas shows “${shown.name}” and passes ${Object.keys(shown.props).join(", ") || "nothing more"} to this ${what}.`
            : `What a ${what} gets as properties when it is empty, loads or has an error. It never gets into the file.`}
        </p>
      </section>
      <section className="inspector-section" aria-label="Getting started">
        <p className="inspector-hint">
          Select an element on the canvas to edit its properties. Double-click
          goes inside a container. Press <kbd>?</kbd> for all shortcuts.
        </p>
      </section>
    </>
  );
}

/** Show values while they are dragged on the canvas or being written. */
function useLive(chosen: readonly Layer[]) {
  const overlay = useStudio(unsaved);
  const below = useStudio((s) => s.below);
  return useMemo(
    () =>
      mergeLayers(
        chosen.map((layer) => layerNow(withPending(layer, overlay), below)),
      ),
    [chosen, overlay, below],
  );
}

/** Turn a container into another kind without losing what it holds. */
function ChangeComponent({ chosen }: { chosen: readonly Layer[] }) {
  const layers = useStudio(layersOf);
  const options = kindsFor(chosen[0]).filter((name) =>
    chosen.every((l) => canBecome(layers, l, name)),
  );
  if (!options.length) return null;
  return (
    <ActionMenu
      label="Change component"
      triggerClassName="icon-button"
      triggerContent={<Glyph name="repeat" />}
      items={options.map((name) => ({
        label: `Change to ${name}`,
        icon: <Glyph name={iconOf({ ...chosen[0], name })} />,
        run: () =>
          void retagLayers(
            chosen.map((l) => l.id),
            name,
          ),
      }))}
    />
  );
}

/** What is selected, what can be done to it, and the way out of it. */
const Title = memo(function Title({
  chosen,
  layers,
  locked,
}: {
  chosen: readonly Layer[];
  layers: readonly Layer[];
  locked: boolean;
}) {
  const [saved] = chosen;
  const several = chosen.length > 1;
  const names = new Set(chosen.map((l) => l.name));
  const parents = several ? [] : pathTo(layers, saved.id).slice(0, -1);
  const fixed = chosen.find((l) => !isRemovable(l) && !l.scoped);
  return (
    <>
      <header className="inspector-title">
        <Glyph name={names.size > 1 ? "Layer" : iconOf(saved)} />
        <h2 title={several ? undefined : nameOfLayer(saved)}>
          {several ? `${chosen.length} layers` : nameOfLayer(saved)}
        </h2>
        {(several ? names.size === 1 : nameOfLayer(saved) !== saved.name) && (
          <small title={saved.name}>{saved.name}</small>
        )}
        {!locked && <ChangeComponent chosen={chosen} />}
        {!several && !locked && insertTarget() === saved && (
          <Button
            type="button"
            className="icon-button"
            aria-label={`Insert into ${saved.name}`}
            title="Insert component (/)"
            onClick={() => openInsert()}
          >
            <AddIcon />
          </Button>
        )}
        <ActionMenu
          label="Layer actions"
          triggerClassName="icon-button"
          triggerContent={<MoreIcon />}
          groups={menuActions()}
          status={fixed && whyFixed(fixed)}
        />
      </header>
      {parents.length > 0 && (
        <nav className="inspector-path" aria-label="Parent layers">
          {parents.map((parent) => (
            <button
              key={parent.id}
              type="button"
              data-nox-focus-ring=""
              onClick={() => selectNear(parent.id)}
            >
              {nameOfLayer(parent)}
            </button>
          ))}
        </nav>
      )}
    </>
  );
});

const autoNames = [
  "direction",
  "align",
  "justify",
  "gap",
  "wrap",
  "rowGap",
  "columnGap",
];
const flexNames = "flexDirection flexWrap alignItems justifyContent gap".split(
  " ",
);
const gridNames =
  "gridTemplateColumns alignItems justifyItems justifyContent gap".split(" ");
/** Whether a style matters because the element is a flex container or a grid. */
const isLaidOutBy = (display: string | undefined, name: string) =>
  /^(inline-)?flex$/.test(display ?? "")
    ? flexNames.includes(name)
    : /^(inline-)?grid$/.test(display ?? "") && gridNames.includes(name);
function Properties({
  chosen,
  more,
  onMore,
}: {
  chosen: readonly Layer[];
  more: readonly SectionName[];
  onMore: (name: SectionName) => void;
}) {
  const saved = useLive(chosen);
  const values = useClassValues(saved);
  const layer = values?.layer ?? saved;
  const several = chosen.length > 1;
  const names = new Set(chosen.map((l) => l.name));
  usePreviewCleanup();
  const instance = useStudio((s) => s.instance);
  const selection = useStudio((s) => s.selection);
  const layers = useStudio(layersOf);
  /** The size of all of them, if it is the same. */
  const common = (axis: "width" | "height") => {
    const sizes = chosen.map((l) => {
      const node = nodeOf(l.id);
      return node && Math.round(rectOf(node)[axis]);
    });
    return sizes.every((size) => size === sizes[0]) ? sizes[0] : "mixed";
  };
  const sizeOf = (axis: "width" | "height") => {
    if (several) return common(axis);
    const node = nodeOf(layer.id, instance);
    return node && rectOf(node)[axis];
  };
  /** What a field without a number of its own shows. The others need not follow a drag. */
  const missing = (axis: "width" | "height") => {
    const value = layer.fields.find((f) => f.name === axis)?.value;
    return typeof value === "number" ? undefined : sizeOf(axis);
  };
  const measured: Record<string, number | "mixed" | undefined> = {
    width: useMeasured(() => missing("width")),
    height: useMeasured(() => missing("height")),
  };
  // A text, because the canvas makes new objects all the time.
  const painted = useMeasured(() => {
    const looks = chosen.flatMap(
      (l) => nodeOf(l.id, several ? 0 : instance)?.look ?? [],
    );
    return JSON.stringify([
      mergeInherited(
        looks.flatMap(({ paint }) => (paint ? [inheritedOf(paint)] : [])),
      ),
      mergeInherited(looks.map(layoutOf)),
    ]);
  });
  const [inherited, laidOut]: [Inherited, Inherited] = useMemo(
    () => JSON.parse(painted),
    [painted],
  );
  const auto = names.size === 1 && layer.name === "Stack";
  const styled = hasSides(layer) && isStyled(layer, "padding", paddingProps);
  const mixed = !several && runsOf(layer).length > 0;
  const locked = useStudio(lockedBy);
  const waiting = useStudio((s) => s.choices.length > 0);
  const source = useStudio((s) => s.source);
  const hiddenProps = [
    ...chosen.flatMap((l) => ownOf(l)?.hiddenProps ?? []),
    ...(several ? [] : handledHere(chosen[0], source)),
  ];
  return (
    <>
      <Title chosen={chosen} layers={layers} locked={!!locked} />
      {!several && <InstanceBadge layer={chosen[0]} />}
      {!several && <SharedBadge layer={chosen[0]} />}
      {locked && (
        <p
          className="inspector-locked"
          role="note"
          data-waiting={waiting || undefined}
        >
          <Glyph name="lock" size={14} />
          {locked}
          {waiting && " Your change is saved then."}
        </p>
      )}
      <Tidy selection={selection} />
      {!several && (
        <Editable className="inspector-fields">
          <AppliesTo layer={chosen[0]} />
          <Wiring layer={chosen[0]} />
        </Editable>
      )}
      {!several && <Advice layer={chosen[0]} />}
      {!several && <StyleSheets layer={chosen[0]} />}
      {/* The values stay readable while somebody else has the file. */}
      <Editable className="inspector-fields">
        {values && <NewValues values={values} />}
        {sections.map((name) => {
          const own = layer.fields.filter(
            (f) =>
              sectionOf(layer, f) === name &&
              f.name !== nameAttribute &&
              !isIdle(layer, f) &&
              !hiddenProps.includes(f.name) &&
              !isRun(f.name) &&
              !(styled && isPadding(f.name)) &&
              !(mixed && f.name === "content"),
          );
          const looks = name === "Appearance" && own.some(isAppearance);
          const padding = name === "Spacing" && hasSides(layer) && !styled;
          const open = more.includes(name);
          const hidden = own.filter(
            (f) =>
              isRare(layer, f) &&
              !(looks && isAppearance(f)) &&
              !(padding && isPadding(f.name)) &&
              !isMixed(f) &&
              // Shown with the rest of the auto layout controls.
              !(auto && autoNames.includes(f.name) && !/Gap/.test(f.name)) &&
              !(layer.html && isLaidOutBy(laidOut.display, f.name)),
          );
          const shown = own.filter(
            (f) => !(auto && autoNames.includes(f.name) && !hidden.includes(f)),
          );
          const visible = shown.filter(
            (f) =>
              (open || !hidden.includes(f)) &&
              !(padding && isPadding(f.name)) &&
              !(looks && isAppearance(f)),
          );
          const autoSection = auto && name === "Layout";
          const text = mixed && name === "Content";
          if (!own.length && !text) return null;
          const offsets = visible.filter(
            (f) => (f.name === "x" || f.name === "y") && !f.locked,
          );
          const label = autoSection ? "Auto layout" : name;
          return (
            <section
              key={name}
              className="inspector-section"
              aria-label={label}
            >
              <h3>
                {label}
                {hidden.length > 0 && (
                  <button
                    type="button"
                    className="more"
                    data-nox-focus-ring=""
                    aria-expanded={open}
                    aria-label={`${open ? "Fewer" : "More"} ${label.toLowerCase()} properties`}
                    title={hidden.map((f) => labelOf(f.name, layer)).join(", ")}
                    onClick={() => onMore(name)}
                  >
                    {open ? "Less" : "More"}
                  </button>
                )}
              </h3>
              {text && <MixedContent layer={layer} />}
              {autoSection && <AutoLayout layer={layer} />}
              {padding && (
                <Padding
                  layer={layer}
                  instance={instance}
                  inherited={laidOut.padding}
                />
              )}
              {looks && (
                <Appearance
                  layer={layer}
                  inherited={{ ...laidOut, ...inherited }}
                />
              )}
              {visible
                .filter((f) => !offsets.includes(f) && f.name !== "below")
                .map((f) => (
                  <Fragment key={f.name}>
                    <Field
                      layer={layer}
                      field={f}
                      measured={measured[f.name]}
                      inherited={
                        name === "Typography" || name === "Appearance"
                          ? inheritedFor(inherited, f.name)
                          : inheritedFor(laidOut, f.name) || undefined
                      }
                    />
                    {f.name === "className" && <BareClasses layers={chosen} />}
                  </Fragment>
                ))}
              {offsets.length > 0 && (
                <div className="field-pair">
                  {offsets.map((f) => (
                    <NumberField
                      key={f.name}
                      layer={layer}
                      field={f}
                      prefix={f.name.toUpperCase()}
                      measured={0}
                    />
                  ))}
                </div>
              )}
              {visible
                .filter((f) => f.name === "below")
                .map((f) => (
                  <Field key={f.name} layer={layer} field={f} />
                ))}
            </section>
          );
        })}
      </Editable>
      {!several && !locked && <TableTools id={chosen[0].id} />}
      {!layer.fields.length && (
        <section className="inspector-section">
          <p className="inspector-hint">
            {several
              ? "These layers have no properties in common."
              : `${layer.name} has no properties to edit here.`}
          </p>
        </section>
      )}
      {!several && !locked && <PropertyOfComponent layer={chosen[0]} />}
      {!several && <Source {...sourceOf(layer)} />}
    </>
  );
}

/** Lets the uses of the open component have something of a layer their own way. */
function PropertyOfComponent({ layer }: { layer: Layer }) {
  const component = useStudio((s) => s.component);
  const possible = useStudio((s) => canExpose(layer, s));
  if (!component || !possible) return null;
  return (
    <section className="inspector-section" aria-label="Component property">
      <h3>Property of {component}</h3>
      <Button
        type="button"
        variant="outline"
        onClick={() => void askProperty(layer.id)}
      >
        Make a property…
      </Button>
      <p className="inspector-hint">
        Every use of {component} can then have its own text, look or content
        here.
      </p>
    </section>
  );
}

/** The rows and columns of the table that a layer is in. */
function TableTools({ id }: { id: string }) {
  // With what is possible after somebody agrees to change every row of a list.
  const layers = useStudio(potentialLayers);
  const actions = tableActions(layers, id);
  if (!actions.length) return null;
  return (
    <section className="inspector-section" aria-label="Table">
      <h3>Table</h3>
      <div className="table-tools">
        {actions.map(({ label, run }) => (
          <button
            key={label}
            type="button"
            className="structure-add"
            data-nox-focus-ring=""
            onClick={run}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

const sourceOf = ({ name, line, opening, module, placement }: Layer) => ({
  name,
  line,
  opening,
  module,
  placement,
});
const Source = memo(function Source({
  name,
  line,
  opening,
  module,
  placement,
}: ReturnType<typeof sourceOf>) {
  const file = useStudio((s) => s.model.file);
  return (
    <section className="inspector-section source" aria-label="Source">
      <h3>
        Source
        <button
          type="button"
          data-nox-focus-ring=""
          title={`${file}. Show in the Code panel`}
          onClick={() => showCode(line)}
        >
          {nameOf(file)}:{line}
        </button>
      </h3>
      {module && (
        <p className="inspector-hint">
          {name} comes from <code>{module}</code>.
        </p>
      )}
      {placement && placement.by !== "root" && (
        <p className="inspector-hint">
          <button
            type="button"
            className="placement"
            data-nox-focus-ring=""
            onClick={() => showCode(placement.line)}
          >
            {placement.reason}
          </button>
        </p>
      )}
      <pre>{dedent(opening)}</pre>
    </section>
  );
});

/** The opening tag starts mid-line, so only its later lines are indented. */
function dedent(text: string) {
  const [first, ...rest] = text.split("\n");
  const indent = Math.min(...rest.map((line) => line.search(/\S|$/)));
  return [first, ...rest.map((line) => line.slice(indent))].join("\n");
}
