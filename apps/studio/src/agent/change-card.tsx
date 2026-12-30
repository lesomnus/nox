import { useEffect, useMemo, useState } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { isActive, readTask, type TaskWithDrafts } from "../client";
import { Anchored } from "../canvas/anchored";
import { nodeOf, nodesOf, rectOf } from "../canvas/dom";
import { useCodeColors } from "../code/colors";
import { Glyph } from "../icons";
import {
  getSession,
  holderOf,
  isReviewing,
  layerById,
  nameOf,
  nameOfLayer,
  notify,
  useStudio,
} from "../state/store";
import type { LayerChange } from "../state/compare";
import {
  areKnown,
  isElsewhere,
  markKey,
  modelsMissing,
  nodesOfMark,
  sameMark,
  useDraft,
  useLayerChanges,
  useMarked,
  useMarksShown,
  type Marked,
} from "../state/marks";
import type { Elsewhere } from "../state/elsewhere";
import { ruleWords, whatRuleTakes, withOldRule } from "../state/rule-changes";
import { openInside } from "../state/screens";
import { lineOfGone } from "../canvas/gone";
import { revealWhenShown } from "../canvas/view";
import { layerOf, titleOfLayer } from "./change-words";
import { useTexts } from "./changes";
import { DiffTable } from "./diff-view";
import {
  inspect,
  inspectSoon,
  updateInspected,
  useAskShows,
  useAssistant,
} from "./state";
import {
  besideMove,
  canTakeBack,
  classWords,
  isTagOnly,
  takeBack,
  takeBackRule,
  whatItTakes,
} from "./take-back";
import { Actions, isMine, useServer } from "./task-card";

const glyphs = {
  added: "add",
  wrapped: "frame",
  changed: "pencil",
  moved: "repeat",
  removed: "minus",
} as const;
const glyphOf = (change: Marked) =>
  change.kind === "inside"
    ? "frame"
    : change.kind === "rule"
      ? "pencil"
      : glyphs[change.kind];
const titleOf = (change: Marked) =>
  change.kind === "inside"
    ? `Changed inside ${change.name}`
    : change.kind === "rule"
      ? `${ruleKinds[change.rule.kind]} ${change.rule.selector}`
      : titleOfLayer(change);
const ruleKinds = { added: "Added", changed: "Changed", removed: "Removed" };

/** What is different in a component or in a rule, one line for each. */
const linesOf = (change: Elsewhere) =>
  change.kind === "rule"
    ? change.rule.says
    : [...change.changes.map(titleOfLayer), ...change.rules.map(ruleWords)];
/** Goes to a change that is inside of a component. */
async function goInside(change: Elsewhere & { kind: "inside" }) {
  const { node, key } = change.target;
  if (!(await openInside(change.nodes[0], node))) return;
  inspectSoon(key);
  revealWhenShown(node);
}

/** What a click on a changed layer opens. It is on the corner that has no handle over it. */
export function ChangeButton({
  change,
  order = 0,
}: {
  change: Marked;
  /** Among those of the same element. */
  order?: number;
}) {
  const key = markKey(change);
  const held = useStudio((s) => holderOf(s)?.task?.id);
  const shown = useDraft()?.task.id;
  const draft = held ?? shown;
  const open = useAssistant(
    ({ inspected }) => !!inspected && markKey(inspected.change) === key,
  );
  const title = titleOf(change);
  const lines = isElsewhere(change) ? linesOf(change) : [];
  const [label, hint] = !isElsewhere(change)
    ? [
        `${title}, line ${layerOf(change).line}`,
        `${title}. Click to see the code.`,
      ]
    : change.kind === "inside"
      ? [
          `${title}: ${lines.join(", ")}`,
          `${title}: ${lines.join(", ")}. Click to open it.`,
        ]
      : [
          `${title}: ${lines.join(", ")} in ${nameOf(change.path)}`,
          `${ruleWords(change.rule)} in ${nameOf(change.path)}. Click to see the code.`,
        ];
  return (
    <button
      type="button"
      className="mark-open"
      data-kind={change.kind}
      style={{ right: order * 18 }}
      aria-label={label}
      aria-expanded={open}
      title={hint}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() =>
        change.kind === "inside"
          ? void goInside(change)
          : inspect(open ? undefined : change, draft)
      }
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        inspect(undefined);
      }}
    >
      <Glyph name={glyphOf(change)} size={10} />
    </button>
  );
}

/** A piece of a file as if it began at the start of a line. */
function dedent(source: string, from: number, to: number) {
  const line = source.slice(source.lastIndexOf("\n", from - 1) + 1, from);
  const indent = /^\s*/.exec(line)![0];
  return source.slice(from, to).replaceAll(`\n${indent}`, "\n");
}
/** The code that a change is about. What is inside of a changed container is not part of it. */
export function codeOf(change: LayerChange, old: string, now: string) {
  const { before, after } = change;
  const tag = isTagOnly(change);
  const piece = (source: string, layer: LayerChange["after"]) =>
    layer
      ? dedent(source, layer.start, tag ? layer.openingEnd : layer.end)
      : "";
  return { before: piece(old, before), after: piece(now, after) };
}

/** The change that somebody opened, if it still is one. */
function useInspected() {
  const inspected = useAssistant((s) => s.inspected);
  const changes = useMarked();
  const shown = useMarksShown();
  const design = useStudio((s) => s.mode === "design");
  const file = useStudio((s) => s.model.file);
  const held = useStudio((s) => holderOf(s)?.task?.id);
  const draft = useDraft()?.task;
  const task = useServer()?.tasks.find((t) => t.id === held) ?? draft;
  const change = useMemo(
    () => inspected && sameMark(inspected.change, changes),
    [inspected, changes],
  );
  if (!inspected || !change || !shown || !design) return null;
  if (!task || !isActive(task)) return null;
  if (inspected.task !== task.id || inspected.file !== file) return null;
  const { serial } = inspected;
  return { serial, change, changes, task };
}

/** Keeps the open change in step with the draft, and closes it once it is not there any more. */
function useFollowing() {
  const inspected = useAssistant((s) => s.inspected);
  const target = useAssistant((s) => s.target);
  const layers = useLayerChanges();
  const changes = useMarked();
  const file = useStudio((s) => s.model.file);
  const held = useStudio((s) => holderOf(s)?.task?.id);
  const draft = useDraft()?.task.id;
  const server = useServer();
  useEffect(() => {
    // The component of the change is on the canvas now, and its changes come a moment later.
    const found = target && changes.find((c) => markKey(c) === target);
    if (found) inspect(found, held ?? draft);
  }, [target, changes, held, draft]);
  useEffect(() => {
    if (!inspected || !server) return;
    const { serial, change, leaving } = inspected;
    const task = server.tasks.find((t) => t.id === inspected.task);
    // It was saved or discarded, or belongs to another screen, as anybody can see.
    if (!task || !isActive(task) || inspected.file !== file)
      return updateInspected(serial, undefined);
    if ((held ?? draft) !== task.id) return;
    if (isElsewhere(change) ? modelsMissing() : !areKnown(layers)) return;
    const now = sameMark(change, changes);
    if (now)
      return void (now !== change && updateInspected(serial, { change: now }));
    updateInspected(serial, undefined);
    if (!leaving)
      notify(
        `“${titleOf(change)}” was closed. The draft no longer has this change.`,
      );
  }, [inspected, changes, layers, file, held, draft, server]);
}

/** One change of a draft: its code before and after, next to its layer. */
export function ChangeCard() {
  useFollowing();
  const found = useInspected();
  const inBox = useAskShows(found?.task.id);
  if (!found || inBox) return null;
  const { change } = found;
  return (
    <Anchored
      key={found.serial}
      className="change-card"
      gap={10}
      area={() => {
        const node = nodeOf(nodesOfMark(change)[0]);
        if (!node) return;
        const line = change.kind === "removed" && lineOfGone(change, node);
        return line || rectOf(node);
      }}
      on={nodesOf(nodesOfMark(change)[0]).slice(0, 1)}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        inspect(undefined);
      }}
    >
      <Details {...found} />
    </Anchored>
  );
}
/** The same in the box of the request, which would be in the way of another one. */
export function ChangeInBox() {
  const found = useInspected();
  return found && <Details key={found.serial} {...found} />;
}

type Found = {
  serial: number;
  change: Marked;
  changes: readonly Marked[];
  task: TaskWithDrafts;
};
function Details({ serial, change, changes, task }: Found) {
  const layers = useMemo(
    () => changes.filter((c): c is LayerChange => !isElsewhere(c)),
    [changes],
  );
  return (
    <div className="change" role="group" aria-label={titleOf(change)}>
      <Header change={change} changes={changes} task={task} />
      {isElsewhere(change) ? (
        <ElsewhereDetails change={change} task={task} />
      ) : (
        <LayerDetails {...{ serial, change, task }} changes={layers} />
      )}
    </div>
  );
}
function Header({ change, changes, task }: Omit<Found, "serial">) {
  const around = useStudio((s) =>
    change.kind === "removed" ? layerById(s, change.node) : undefined,
  );
  const at = changes.indexOf(change);
  const go = (by: number) =>
    inspect(changes[(at + by + changes.length) % changes.length], task.id);
  return (
    <header>
      <span className="mark-open" data-kind={change.kind}>
        <Glyph name={glyphOf(change)} size={10} />
      </span>
      <b>{titleOf(change)}</b>
      {change.kind === "removed" && around && (
        <small>from {nameOfLayer(around)}</small>
      )}
      <small className="change-count">
        {at + 1} of {changes.length}
      </small>
      {changes.length > 1 && (
        <>
          <Button
            type="button"
            className="icon-button"
            aria-label="Previous change"
            onClick={() => go(-1)}
          >
            <Glyph name="up" size={12} />
          </Button>
          <Button
            type="button"
            className="icon-button"
            aria-label="Next change"
            onClick={() => go(1)}
          >
            <Glyph name="down" size={12} />
          </Button>
        </>
      )}
      <Button
        type="button"
        className="icon-button"
        aria-label="Close this change"
        onClick={() => inspect(undefined)}
      >
        <CloseIcon size={12} />
      </Button>
    </header>
  );
}
/** Both versions of the files of a draft, for the code of a change. */
const useFiles = (task: TaskWithDrafts) =>
  useTexts(true, task.step, async () =>
    (await readTask(getSession().client, task.id)).files.map(
      ({ path, baseSource, source }) => ({
        path,
        before: baseSource,
        after: source,
      }),
    ),
  );

function ElsewhereDetails({
  change,
  task,
}: {
  change: Elsewhere;
  task: TaskWithDrafts;
}) {
  const colors = useCodeColors();
  const { texts, problem } = useFiles(task);
  const file = texts?.find((t) => t.path === change.path);
  const reviewing = isMine(task) && task.state === "submitted";
  const [busy, setBusy] = useState(false);
  const old = useMemo(
    () =>
      change.kind === "rule" && file
        ? withOldRule(file.before, file.after, change.rule.key)
        : undefined,
    [change, file],
  );
  return (
    <>
      {problem && (
        <p className="card-problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="change-lines">
        {linesOf(change).map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {change.kind === "rule" && file && (
        <div
          className="diff"
          style={colors}
          tabIndex={0}
          data-nox-focus-ring=""
        >
          <DiffTable
            path={change.path}
            style="unified"
            before={file.before}
            after={file.after}
          />
        </div>
      )}
      {change.kind === "inside" ? (
        <Actions>
          {(act) => (
            <Button type="button" onClick={act(() => goInside(change))}>
              <Glyph name="frame" size={12} />
              Open {change.name}
            </Button>
          )}
        </Actions>
      ) : (
        reviewing &&
        file &&
        (old === undefined ? (
          <p className="card-hint">
            This one cannot be taken back alone. Change {nameOf(change.path)} by
            hand, or discard the draft.
          </p>
        ) : (
          <Actions>
            {(act) => (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={act(async () => {
                    setBusy(true);
                    try {
                      await takeBackRule(change, task, file.after, old);
                    } finally {
                      setBusy(false);
                    }
                  })}
                >
                  <Glyph name="undo" size={12} />
                  Take back
                </Button>
                <small>{whatRuleTakes(change.rule)}</small>
              </>
            )}
          </Actions>
        ))
      )}
    </>
  );
}

function LayerDetails({
  serial,
  change,
  changes,
  task,
}: {
  serial: number;
  change: LayerChange;
  changes: readonly LayerChange[];
  task: TaskWithDrafts;
}) {
  const path = useStudio((s) => s.model.file);
  const reviewing = useStudio(isReviewing) && isMine(task);
  const colors = useCodeColors();
  const requests = useAssistant(
    (s) =>
      s.chat?.getState().turns.filter((t) => t.task === task.id).length ?? 1,
  );
  const [busy, setBusy] = useState(false);
  const { texts, problem } = useFiles(task);
  const file = texts?.find((t) => t.path === path);
  const other = besideMove(change, changes);
  const alsoMoved =
    change.kind === "changed" &&
    changes.some((c) => c.kind === "moved" && c.node === change.node);
  const code = useMemo(() => {
    if (!file) return undefined;
    // The canvas can be a step ahead of what was read.
    const fits = (source: string, layer: LayerChange["after"]) =>
      !layer || source.slice(layer.start, layer.openingEnd) === layer.opening;
    return fits(file.before, change.before) && fits(file.after, change.after)
      ? codeOf(other || change, file.before, file.after)
      : undefined;
  }, [file, change, other]);
  return (
    <>
      {classWords(other || change).map((words) => (
        <p key={words} className="card-hint">
          {words}
        </p>
      ))}
      {problem && (
        <p className="card-problem" role="alert">
          {problem}
        </p>
      )}
      {code && (
        <div
          className="diff"
          style={colors}
          tabIndex={0}
          data-nox-focus-ring=""
        >
          {(change.kind === "moved" || alsoMoved) && (
            <p className="diff-skipped">
              {other
                ? "In another place, and different too:"
                : alsoMoved
                  ? "It is in another place too."
                  : code.before === code.after
                    ? "The same code, in another place."
                    : "In another place. What else is different in it has its own marks."}
            </p>
          )}
          {(change.kind !== "moved" || other) && (
            <DiffTable
              path={path}
              style="unified"
              first={{
                before: change.before?.line ?? 1,
                after: change.after?.line ?? 1,
              }}
              {...code}
            />
          )}
        </div>
      )}
      {reviewing && file && canTakeBack(change) ? (
        <Actions>
          {(act) => (
            <>
              <Button
                type="button"
                disabled={busy}
                title="Undo brings it back. The other changes stay in the draft."
                onClick={act(async () => {
                  setBusy(true);
                  updateInspected(serial, { leaving: true });
                  try {
                    await takeBack(change, file.before);
                    updateInspected(serial, undefined);
                  } finally {
                    updateInspected(serial, { leaving: false });
                    setBusy(false);
                  }
                })}
              >
                <Glyph name="undo" size={12} />
                Take back
              </Button>
              <small>{whatItTakes(change, requests, changes)}</small>
            </>
          )}
        </Actions>
      ) : (
        reviewing &&
        !canTakeBack(change) && (
          <p className="card-hint">
            This one cannot be taken back alone. Change it by hand, or discard
            the draft.
          </p>
        )
      )}
    </>
  );
}
