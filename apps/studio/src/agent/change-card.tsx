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
  nameOfLayer,
  notify,
  useStudio,
} from "../state/store";
import type { LayerChange } from "../state/compare";
import {
  areKnown,
  sameChange,
  subjectOf,
  useLayerChanges,
  useMarksShown,
} from "../state/marks";
import { useTexts } from "./changes";
import { DiffTable } from "./diff-view";
import { inspect, updateInspected, useAskShows, useAssistant } from "./state";
import {
  canTakeBack,
  classWords,
  isTagOnly,
  isWhole,
  takeBack,
  whatItTakes,
} from "./take-back";
import { Actions, isMine, useServer } from "./task-card";

const words = {
  added: "Added",
  wrapped: "Wrapped in",
  changed: "Changed",
  moved: "Moved",
  removed: "Removed",
};
const glyphs = {
  added: "add",
  wrapped: "frame",
  changed: "pencil",
  moved: "repeat",
  removed: "minus",
} as const;
const layerOf = ({ after, before }: LayerChange) => (after ?? before)!;
const titleOf = (change: LayerChange) =>
  `${words[change.kind]} ${nameOfLayer(layerOf(change))}`;

/** What a click on a changed layer opens. It is on the corner that has no handle over it. */
export function ChangeButton({
  change,
  order = 0,
}: {
  change: LayerChange;
  /** Among those of the same element. */
  order?: number;
}) {
  const open = useAssistant(
    ({ inspected }) =>
      !!inspected && subjectOf(inspected.change) === subjectOf(change),
  );
  return (
    <button
      type="button"
      className="mark-open"
      data-kind={change.kind}
      style={{ right: order * 18 }}
      aria-label={`${titleOf(change)}, line ${layerOf(change).line}`}
      aria-expanded={open}
      title={`${titleOf(change)}. Click to see the code.`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => inspect(open ? undefined : change)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        inspect(undefined);
      }}
    >
      <Glyph name={glyphs[change.kind]} size={10} />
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
  const changes = useLayerChanges();
  const shown = useMarksShown();
  const design = useStudio((s) => s.mode === "design");
  const holder = useStudio(holderOf);
  const file = useStudio((s) => s.model.file);
  const task = useServer()?.tasks.find((t) => t.id === holder?.task?.id);
  const change = useMemo(
    () => inspected && sameChange(inspected.change, changes),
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
  const changes = useLayerChanges();
  const file = useStudio((s) => s.model.file);
  const holder = useStudio((s) => holderOf(s)?.task?.id);
  const server = useServer();
  useEffect(() => {
    if (!inspected || !server) return;
    const { serial, change, leaving } = inspected;
    const task = server.tasks.find((t) => t.id === inspected.task);
    // It was saved or discarded, or belongs to another screen, as anybody can see.
    if (!task || !isActive(task) || inspected.file !== file)
      return updateInspected(serial, undefined);
    if (holder !== task.id || !areKnown(changes)) return;
    const now = sameChange(change, changes);
    if (now)
      return void (now !== change && updateInspected(serial, { change: now }));
    updateInspected(serial, undefined);
    if (!leaving)
      notify(
        `“${titleOf(change)}” was closed. The draft no longer has this change.`,
      );
  }, [inspected, changes, file, holder, server]);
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
        const node = nodeOf(change.node);
        return node && rectOf(node);
      }}
      on={nodesOf(change.node).slice(0, 1)}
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

function Details({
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
  const around = useStudio((s) => layerById(s, change.node));
  const colors = useCodeColors();
  const requests = useAssistant(
    (s) =>
      s.chat?.getState().turns.filter((t) => t.task === task.id).length ?? 1,
  );
  const [busy, setBusy] = useState(false);
  const { texts, problem } = useTexts(true, task.step, async () =>
    (await readTask(getSession().client, task.id)).files.map(
      ({ path, baseSource, source }) => ({
        path,
        before: baseSource,
        after: source,
      }),
    ),
  );
  const file = texts?.find((t) => t.path === path);
  const code = useMemo(() => {
    if (!file) return undefined;
    // The canvas can be a step ahead of what was read.
    const fits = (source: string, layer: LayerChange["after"]) =>
      !layer || source.slice(layer.start, layer.openingEnd) === layer.opening;
    return fits(file.before, change.before) && fits(file.after, change.after)
      ? codeOf(change, file.before, file.after)
      : undefined;
  }, [file, change]);
  const at = changes.indexOf(change);
  const go = (by: number) =>
    inspect(changes[(at + by + changes.length) % changes.length]);
  return (
    <div className="change" role="group" aria-label={titleOf(change)}>
      <header>
        <span className="mark-open" data-kind={change.kind}>
          <Glyph name={glyphs[change.kind]} size={10} />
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
      {classWords(change).map((words) => (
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
          {code.before === code.after || change.kind === "moved" ? (
            <p className="diff-skipped">
              {code.before === code.after
                ? "The same code, in another place."
                : "In another place. What else is different in it has its own marks."}
            </p>
          ) : (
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
              <small>{whatItTakes(change, requests)}</small>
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
    </div>
  );
}
