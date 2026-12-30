import { useState } from "react";
import { Button } from "@lesomnus/nox";
import {
  aiTasks,
  discardForeign,
  discardTask,
  restoreTask,
  type TaskWithDrafts,
} from "../client";
import { Glyph } from "../icons";
import {
  getSession,
  holderOf,
  nameOf,
  notify,
  useStudio,
} from "../state/store";
import { useTexts, type FileText } from "./changes";
import { diffLines, hunksOf } from "./diff";
import { DiffDialog } from "./diff-view";
import { Actions, isMine, textsOf, useServer } from "./task-card";
import { endOf } from "./words";

/** Whether a draft is gone from its file, but not for good. */
export const isLost = (task: TaskWithDrafts) =>
  task.state === "cancelled" && task.lost.length > 0;

/** Changes as the text of a patch, which other tools can read as well. */
export function patchOf(files: readonly FileText[]) {
  const signs = { same: " ", added: "+", removed: "-" };
  return files
    .map(({ path, before, after }) => {
      let [old, now] = [1, 1];
      const parts = hunksOf(diffLines(before, after), 3).map((hunk) => {
        if ("skipped" in hunk) {
          old += hunk.skipped;
          now += hunk.skipped;
          return "";
        }
        const { lines } = hunk;
        const count = (without: string) =>
          lines.filter((l) => l.kind !== without).length;
        const [gone, come] = [count("added"), count("removed")];
        const head = `@@ -${old},${gone} +${now},${come} @@\n`;
        old += gone;
        now += come;
        return head + lines.map((l) => `${signs[l.kind]}${l.text}\n`).join("");
      });
      return `--- a/${path}\n+++ b/${path}\n${parts.join("")}`;
    })
    .join("");
}

/** What a person can still do with a draft that does not fit its file any more. */
export function LostActions({ task }: { task: TaskWithDrafts }) {
  const [reading, setReading] = useState(false);
  const texts = useTexts(reading, task.step, () => textsOf(task));
  const { client } = getSession();
  return (
    <>
      <Actions>
        {(act) => (
          <>
            <Button
              type="button"
              variant="solid"
              className="primary"
              title="Opens the draft again with every change whose place in the file is still the same"
              onClick={act(async () => {
                const { left } = await restoreTask(client, task);
                notify(
                  left
                    ? `The draft is back without ${left} ${left === 1 ? "change that does" : "changes that do"} not fit any more.`
                    : "The whole draft is back.",
                );
              })}
            >
              Apply what still fits
            </Button>
            <Button type="button" onClick={() => setReading(true)}>
              Show changes
            </Button>
            <Button
              type="button"
              title="Copies them as a patch"
              onClick={act(async () => {
                await navigator.clipboard.writeText(
                  patchOf(await textsOf(task)),
                );
                notify("Copied the changes of the draft.");
              })}
            >
              Copy changes
            </Button>
            <Button
              type="button"
              onClick={act(() =>
                (isMine(task) ? discardTask : discardForeign)(client, task),
              )}
            >
              Discard
            </Button>
          </>
        )}
      </Actions>
      <DiffDialog open={reading} onClose={() => setReading(false)} {...texts} />
    </>
  );
}

/** Says over the canvas that a draft is gone, until the person has decided. */
export function LostBanner() {
  const server = useServer();
  const holder = useStudio(holderOf);
  const file = useStudio((s) => s.model.file);
  if (!server || holder) return null;
  const about = (t: TaskWithDrafts) => t.lost.some((l) => l.path === file);
  // If the window that had it is closed, whoever opens the file decides.
  const lost = aiTasks(server).filter(
    (t) => isLost(t) && (isMine(t) || (t.unattended && about(t))),
  );
  // One of another screen is named as well, or nobody would look for it.
  const task = lost.find(about) ?? lost[0];
  if (!task) return null;
  return (
    <section className="lost-banner" aria-label="Lost draft">
      <p role="status">
        <Glyph name="alert" size={14} />
        <span>
          <b>The draft of {filesOf(task)} is not in the file any more.</b>{" "}
          {endOf(task)}
        </span>
      </p>
      <LostActions task={task} />
    </section>
  );
}
const filesOf = ({ lost }: TaskWithDrafts) =>
  lost.map((l) => nameOf(l.path)).join(", ");
