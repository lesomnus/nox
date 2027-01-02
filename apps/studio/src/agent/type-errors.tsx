import { useState } from "react";
import { Button } from "@lesomnus/nox";
import type { TaskWithDrafts } from "../client";
import { reveal } from "../canvas/view";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import {
  getSession,
  getState,
  holderOf,
  nameOf,
  select,
  setMode,
} from "../state/store";
import { DiffDialog } from "./diff-view";
import { appInfo } from "../state/app";
import { useTexts, type FileText } from "./changes";
import { goTo } from "./state";

const SHOWN = 5;

export const errorsIn = ({ types }: TaskWithDrafts) => types.count;
/** Why nobody knows yet whether there are errors. */
const uncheckedIn = ({ types }: TaskWithDrafts) =>
  types.state === "checking"
    ? "The types are still being checked."
    : types.state === "failed"
      ? "The types could not be checked."
      : undefined;
/** What an app without settings for the compiler has to know once about a draft. */
export function withoutSettings({ types }: TaskWithDrafts, paths: string[]) {
  const code = paths.filter((path) => /\.[cm]?[jt]sx?$/.test(path));
  if (!appInfo().withoutConfig || !code.length || types.count) return;
  if (types.state !== "done" && types.state !== "unknown") return;
  // The compiler leaves out JavaScript if nobody asks for it.
  const checked =
    types.state === "done" && code.some((path) => /\.[cm]?tsx?$/.test(path));
  return checked
    ? "Types are checked without strict rules: this app has no tsconfig.json."
    : "Types are not checked: this app has no tsconfig.json.";
}
/** Whether saving asks once more. */
export const asksToSave = (task: TaskWithDrafts) =>
  errorsIn(task) > 0 || !!uncheckedIn(task);
const inWords = (count: number) =>
  `${count} ${count === 1 ? "error" : "errors"}`;

/** Goes to a line of a draft, if the canvas shows that version. */
async function show(task: TaskWithDrafts, path: string, line: number) {
  if (getState().model.file !== path && !(await goTo(path))) return;
  // Code that was allowed a moment ago is on its way to the canvas.
  const { documents } = getSession().client.state ?? {};
  const draft = task.drafts.find((d) => documents?.[d.document]?.path === path);
  for (let tries = 0; draft && tries < 20; tries++) {
    if (getState().model.revision === draft.revision) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const state = getState();
  showCode(line);
  if (holderOf(state)?.task?.id !== task.id) return;
  const layer = state.model.layers.find((l) => l.line === line);
  if (!layer) return;
  setMode("design");
  select(layer.id);
  reveal(layer.id);
}

/** What is wrong in a draft, as far as the compiler can tell. */
export function TypeErrors({
  task,
  read,
}: {
  task: TaskWithDrafts;
  read: () => Promise<FileText[]>;
}) {
  const [reading, setReading] = useState<{ path: string; line: number }>();
  const code = useTexts(!!reading, task.step, read);
  const { count, errors, state } = task.types;
  const pathOf = (document: string) =>
    getSession().client.state?.documents[document]?.path ?? "";
  if (!count) {
    const paths = task.drafts.map((d) => pathOf(d.document));
    const unchecked = uncheckedIn(task) ?? withoutSettings(task, paths);
    return unchecked ? (
      <p className="card-hint" role="status">
        {unchecked}
      </p>
    ) : null;
  }
  // The canvas has an earlier version until the code may run.
  const held = task.execution === "pending" || task.execution === "denied";
  const more = count - Math.min(errors.length, SHOWN);
  return (
    <div className="type-errors" role="group" aria-label="Errors in this draft">
      <strong>
        <Glyph name="alert" size={14} />
        {inWords(count)} {errors.some((e) => e.path) ? "with" : "in"} this draft
        {state === "checking" && <small>Checking again…</small>}
      </strong>
      <ul>
        {errors.slice(0, SHOWN).map((error, index) => {
          const { document, line, message } = error;
          const path = document ? pathOf(document) : (error.path ?? "");
          const where = document
            ? `${nameOf(path)}, line ${line}`
            : `${path}, line ${line}, not in this draft`;
          // Studio opens nothing else by itself.
          if (!document && !path.endsWith(".tsx"))
            return (
              <li key={index} title={message}>
                <span>{message}</span>
                <small>{where}</small>
              </li>
            );
          return (
            <li key={index}>
              <button
                type="button"
                data-nox-focus-ring="inset"
                title={message}
                onClick={() =>
                  held && document
                    ? setReading({ path, line })
                    : void show(task, path, line)
                }
              >
                <span>{message}</span>
                <small>{where}</small>
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && <small>and {more} more</small>}
      <DiffDialog
        open={!!reading}
        onClose={() => setReading(undefined)}
        target={reading}
        {...code}
      />
    </div>
  );
}

/** Whether a draft is what the files are already, after every change of it was taken back. */
export const isNothing = ({ drafts }: TaskWithDrafts) =>
  drafts.length > 0 && drafts.every((d) => d.revision === d.baseRevision);

/**
 * Saves a draft. One that has errors, or may have some that nobody knows yet, asks once more, since
 * it can break the screen.
 */
export function SaveButton({
  task,
  save,
  primary,
  disabled,
  title,
}: {
  task: TaskWithDrafts;
  save: () => Promise<unknown>;
  /** Nothing else is asked first. */
  primary?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  // Another version is another question.
  const [sure, setSure] = useState<number>();
  const count = errorsIn(task);
  if (isNothing(task)) return null;
  const unchecked = count ? undefined : uncheckedIn(task);
  const how = count ? `with ${inWords(count)}` : "unchecked";
  const asks = asksToSave(task);
  if (!asks || disabled)
    return (
      <Button
        type="button"
        variant="solid"
        className={primary && !asks ? "primary" : undefined}
        disabled={disabled}
        title={title}
        onClick={save}
      >
        Save
      </Button>
    );
  if (sure !== task.step)
    return (
      <Button
        type="button"
        data-save=""
        title={title}
        onClick={() => setSure(task.step)}
      >
        Save {how}
      </Button>
    );
  return (
    <>
      <span className="save-sure" role="alert">
        Save {how}? The screen may not work.
      </span>
      <Button type="button" variant="solid" autoFocus onClick={save}>
        Save anyway
      </Button>
      <Button type="button" onClick={() => setSure(undefined)}>
        Not yet
      </Button>
    </>
  );
}
