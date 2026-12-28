import { useState } from "react";
import { ActivityDots, RelativeTime, ScrollArea } from "@lesomnus/nox";
import {
  isActive,
  readHistory,
  taskPhase,
  type HistoryEntry,
  type TaskPhase,
  type TaskWithDrafts,
} from "../client";
import { Changes } from "../agent/changes";
import { pathIn, TravelButton, useServer } from "../agent/task-card";
import { oneEach, wordsFor } from "../agent/reach-words";
import { kindsOf, placesOf } from "../agent/words";
import { Glyph } from "../icons";
import { speakerOf } from "../state/speaker";
import {
  getSession,
  isStill,
  isReviewing,
  isWithout,
  nameOf,
  useStudio,
} from "../state/store";
import { leaseOf } from "./lease";
import "./history.css";
import "../agent/agent.css";
import "../code/code.css";

/** The work in progress, who has which file, and everything that was saved, newest first. */
export function HistoryPanel() {
  const state = useServer();
  if (!state) return null;
  const { entries, lost } = state.history;
  // Those that the keyboard takes next, and the next ones in other files.
  const session = getSession();
  const next = (["undo", "redo"] as const).flatMap((op) => [
    session.nextStep(op)?.id,
    session.stepElsewhere(op)?.id,
  ]);
  const tasks = state.tasks.filter(isActive);
  const documents = Object.values(state.documents).filter((d) => !d.deleted);
  const all = [
    ...entries.map((entry) => ({ entry, gone: false })),
    ...lost.map((entry) => ({ entry, gone: true })),
  ].sort((a, b) => b.entry.at - a.entry.at);
  return (
    <ScrollArea scrollbarLabel="Scroll history" className="history">
      <div className="history-columns" data-task={tasks.length > 0}>
        <section aria-label="Saved changes">
          <h3>Saved changes</h3>
          {!all.length && (
            <p className="history-empty">
              Nothing yet. Each drag, edit or request you save becomes one entry
              that you can undo as a whole.
            </p>
          )}
          <ul className="history-list">
            {all.map(({ entry, gone }) => (
              <Entry
                key={`${entry.id}-${entry.at}`}
                entry={entry}
                gone={gone}
                next={!gone && next.includes(entry.id)}
              />
            ))}
          </ul>
        </section>
        <div className="history-side">
          <section aria-label="Current work">
            <h3>Current work</h3>
            {tasks.map((task) => (
              <CurrentTask key={task.id} task={task} />
            ))}
            {!tasks.length && <p className="history-empty">No open task.</p>}
          </section>
          <section aria-label="Files">
            <h3>Files</h3>
            <ul className="history-files">
              {documents.map(({ id, path }) => {
                const { who, text } = leaseOf(state, id);
                return (
                  <li key={id} title={path}>
                    <span>{nameOf(path)}</span>
                    <small data-who={who}>{text}</small>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </ScrollArea>
  );
}

const authorOf = ({ actor, by }: Pick<HistoryEntry, "actor" | "by">) =>
  actor === getSession().client.session ? "You" : speakerOf(by.label);

function Entry({
  entry,
  gone,
  next,
}: {
  entry: HistoryEntry;
  gone: boolean;
  next: boolean;
}) {
  const [open, setOpen] = useState(false);
  // An open draft builds on these entries.
  const locked = useStudio((s) => isStill(s) || isReviewing(s));
  const { summary, by, at, undone, documents } = entry;
  const file = useStudio((s) => s.model.file);
  const paths = documents.map((d) => d.path);
  // An entry that is only about the open file does not have to say so.
  const elsewhere = paths.some((path) => path !== file) ? paths : [];
  const lost = !gone && isWithout(entry);
  const note = gone
    ? "Cannot be undone: a file was saved outside Studio"
    : lost
      ? `Cannot be ${undone ? "redone" : "undone"}: its file was deleted`
      : undone
        ? "Undone"
        : undefined;
  return (
    <li
      className="history-entry"
      data-undone={undone || undefined}
      data-gone={gone || undefined}
      data-stuck={gone || lost || undefined}
    >
      <div>
        <button
          type="button"
          data-nox-focus-ring=""
          aria-expanded={gone ? undefined : open}
          disabled={gone}
          onClick={() => setOpen(!open)}
        >
          <Glyph name="chevron" size={12} />
          <Glyph name={by.kind === "ai" ? "agent" : "cursor"} size={14} />
          <span className="history-summary" title={summary}>
            {summary}
          </span>
          {elsewhere.length > 0 && (
            <span className="history-place" title={elsewhere.join("\n")}>
              {elsewhere.length > 1
                ? `${documents.length} files`
                : nameOf(elsewhere[0])}
            </span>
          )}
          {note && <em>{note}</em>}
          <small>
            {authorOf(entry)} · <RelativeTime value={at} />
          </small>
        </button>
        {next && !locked && !lost && <TravelButton entry={entry} />}
      </div>
      {open && entry.acknowledged.length > 0 && (
        <ul className="history-agreed" aria-label="What you allowed">
          {oneEach(entry.acknowledged, wordsFor).map((c) => (
            <li key={wordsFor(c)} title={c.address ?? undefined}>
              <Glyph name="check" size={12} />
              Allowed: {wordsFor(c)}
            </li>
          ))}
        </ul>
      )}
      {open && !gone && (
        <Changes
          files={documents}
          version={entry.id}
          read={async () =>
            (await readHistory(getSession().client, entry.id)).files
          }
        />
      )}
    </li>
  );
}

const phases: Record<TaskPhase, string> = {
  working: "Working",
  asks_execution: "Working. Its new code does not run yet",
  asks_scope: "Waits for your permission",
  review: "Waits for review",
  saved: "Saved",
  discarded: "Discarded",
  cancelled: "Cancelled",
};
function CurrentTask({ task }: { task: TaskWithDrafts }) {
  const state = useServer();
  const phase = taskPhase(task);
  const ai = task.by.kind === "ai";
  const kinds = kindsOf(task);
  const working = phase === "working" || phase === "asks_execution";
  return (
    <article className="current-task" aria-label={task.summary}>
      <h4>
        {working ? (
          <ActivityDots className="working-dots" />
        ) : (
          <Glyph name="agent" size={14} />
        )}
        {task.summary}
      </h4>
      <dl>
        <dt>Editor</dt>
        <dd>{authorOf(task)}</dd>
        <dt>State</dt>
        <dd>
          {phases[phase]}
          {task.changes.length > 0 &&
            `, ${task.step} ${task.step === 1 ? "edit" : "edits"} so far`}
        </dd>
        <dt>May change</dt>
        <dd>
          {placesOf(task, pathIn(state)).map(({ path, file, parts }) => (
            <span key={path} title={path}>
              {parts === "Whole file"
                ? `All of ${file}`
                : `${parts} in ${file}`}
            </span>
          ))}
        </dd>
        {ai && (
          <>
            <dt>How</dt>
            <dd>
              {kinds.map((kind) => (
                <span key={kind}>{kind}</span>
              ))}
            </dd>
          </>
        )}
      </dl>
    </article>
  );
}
