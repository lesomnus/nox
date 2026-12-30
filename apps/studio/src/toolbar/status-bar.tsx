import { useEffect } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { useProblems } from "../state/issues";
import { panelsIn } from "../panels/registry";
import { mod } from "../state/actions";
import { NetworkMenu } from "./network-menu";
import { People } from "./people";
import type { Missed } from "../client";
import { useApp } from "../state/app";
import { shareSelection } from "../state/others";
import {
  dismiss,
  getSession,
  holderOf,
  isBusy,
  isReviewing,
  nameOf,
  notify,
  setPanel,
  saveAnyway,
  setState,
  undoAnyway,
  useStudio,
  waitingCount,
} from "../state/store";

/** Save state, messages about the file, and the panels docked at the bottom. */
export function StatusBar() {
  const file = useStudio((s) => nameOf(s.model.file));
  const notice = useStudio((s) => s.notice);
  const { reading } = useApp();
  const settling = useStudio((s) => s.settling);
  const busy = useStudio(isBusy);
  const design = useStudio((s) => s.mode === "design");
  const passing = useStudio((s) => s.passing);
  const problems = useProblems();
  const connected = useStudio((s) => s.edit.connected);
  const unsent = useStudio((s) => s.edit.unsent);
  const holder = useStudio((s) => {
    const holder = holderOf(s);
    if (holder?.task?.state === "submitted") return "submitted";
    if (holder?.mine && holder.task?.expansion) return "asks";
    return holder?.label;
  });
  const reviewing = useStudio(isReviewing);
  const waits = useStudio((s) => s.waits);
  const actions = waits.filter((w) => w.said && w.told);
  const other = useStudio((s) => holderOf(s)?.label);
  const count = useStudio(waitingCount);
  const deleted = useStudio((s) => s.edit.deleted);
  const shown = useStudio((s) => s.model.revision);
  const saved = useStudio((s) => s.edit.savedRevision);
  const behind = useStudio((s) => s.model.revision !== s.edit.revision);
  // A rectangle that selects changes nothing.
  const dragging = useStudio((s) => !!s.drag && s.drag.kind !== "marquee");
  const { open, tab } = useStudio((s) => s.panels.bottom);
  useEffect(() => {
    if (notice?.tone !== "info") return;
    const timer = setTimeout(
      () => setState({ notice: undefined }),
      // Somebody has to read it and then get to the button.
      notice.way ? 12_000 : 4000 + 20 * Math.max(0, notice.text.length - 80),
    );
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(shareSelection, []);
  return (
    <footer className="studio-status">
      <div className="docked">
        {panelsIn("bottom").map(({ id, title, word = title, icon }) => {
          const shown = open && tab === id;
          return (
            <Button
              key={id}
              type="button"
              aria-pressed={shown}
              onClick={() => setPanel("bottom", { open: !shown, tab: id })}
            >
              {icon}
              {word}
            </Button>
          );
        })}
      </div>
      <p role="status" data-tone={notice?.tone}>
        {notice?.tone === "info" && !problems.length
          ? notice.text
          : (settling ?? reading)
            ? (settling ?? "Reading the project’s components…")
            : actions.length && !connected
              ? `Studio is disconnected. ${actions.map((w) => w.said).join(", ")} ${actions.length > 1 ? "wait" : "waits"} for a moment.`
              : actions.length && other
                ? `${other} is editing this file. ${actions.map((w) => w.said).join(", ")} ${actions.length > 1 ? "wait" : "waits"} until that is done.`
                : ""}
      </p>
      {actions.length > 0 && (
        <Button
          type="button"
          aria-label={`Cancel ${actions.map((w) => w.said).join(", ")}`}
          onClick={() => {
            for (const action of actions) action.cancel();
          }}
        >
          Cancel
        </Button>
      )}
      {notice?.way && !problems.length && (
        <Button
          type="button"
          onClick={() => {
            setState({ notice: undefined });
            notice.way!.run();
          }}
        >
          {notice.way.label}
        </Button>
      )}
      <NetworkMenu />
      <People />
      <p
        className="save-state"
        data-busy={busy || !connected || !!holder}
        data-broken={problems.length > 0 || deleted}
        // The frame shows a new version a moment after it is saved.
        data-behind={behind || undefined}
        // Which version the canvas shows, and which one the edit server last told of. The tests
        // wait for them.
        data-shown={shown}
        data-saved={saved}
      >
        {!connected
          ? unsent
            ? `Reconnecting… ${unsent === 1 ? "1 change waits" : `${unsent} changes wait`}`
            : "Reconnecting to the edit server…"
          : deleted
            ? `${file} was deleted`
            : problems.length
              ? `${file} has ${problems.length === 1 ? "a problem" : `${problems.length} problems`}`
              : passing
                ? `Using the running app while you hold ${mod}+Alt`
                : !design
                  ? "Preview: using the running app"
                  : reviewing && dragging
                    ? "Release to change the draft, Esc to cancel"
                    : holder === "submitted"
                      ? "Shows changes that are not saved yet"
                      : holder === "asks"
                        ? "The agent waits for your permission"
                        : holder
                          ? `${holder} is changing ${file}${count ? `, ${count === 1 ? "1 change waits" : `${count} changes wait`}` : ""}`
                          : dragging
                            ? "Release to save, Esc to cancel"
                            : busy
                              ? "Saving…"
                              : `Saved to ${file}`}
      </p>
    </footer>
  );
}

/** What somebody typed while Studio was disconnected and has to do again. */
function MissedNotice({ missed }: { missed: Missed }) {
  const file = useStudio((s) => nameOf(s.model.file));
  const { saved, edits } = missed;
  const all = saved + edits.length;
  const lines = edits.flatMap(({ said }) => said);
  const reasons = [...new Set(edits.flatMap((e) => e.reason ?? []))];
  const outdated = edits.some((e) => !e.reason);
  const copy = async () => {
    const text = lines.map(({ what, value }) =>
      value === undefined ? what : `${what}: ${value}`,
    );
    await navigator.clipboard.writeText(text.join("\n")).then(
      () => notify("Copied what was not saved."),
      () => notify("The browser did not let Studio copy it."),
    );
  };
  return (
    <div className="error-notice missed" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>
          {all === 1
            ? "Your change was not saved"
            : `${edits.length} of your ${all} changes ${edits.length === 1 ? "was" : "were"} not saved`}
        </strong>
        <p>
          {`Studio was disconnected when you made ${all === 1 ? "it" : "them"} in ${file}.`}
          {outdated &&
            ` What ${edits.length === 1 ? "this one is" : "these are"} about changed in the file meanwhile.`}
          {reasons.map((reason) => ` ${reason}`)}
          {saved > 0 &&
            ` The other ${saved === 1 ? "one is" : `${saved} are`} saved.`}
        </p>
        <ul>
          {lines.map(({ what, value }, i) => (
            <li key={i}>
              {what}
              {value !== undefined && (
                <>
                  : <code>{value}</code>
                </>
              )}
            </li>
          ))}
        </ul>
        <Button type="button" onClick={() => void copy()}>
          Copy
        </Button>
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={() => getSession().forgetMissed()}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}

/** A rejected edit needs attention, so it stays until dismissed. That undo did nothing does not. */
export function ErrorNotice() {
  const missed = useStudio((s) => s.edit.missed);
  const notice = useStudio((s) => s.notice);
  const refused = useStudio((s) => s.edit.conflict ?? s.edit.error);
  const lost = useStudio((s) => s.edit.refused);
  // Undo that did nothing leaves nothing to do, unless it offers something.
  const passes =
    !missed &&
    !!refused?.code.startsWith("history_") &&
    !refused.anyway &&
    !refused.changed &&
    !refused.overwrites &&
    !lost.length;
  useEffect(() => {
    if (!passes) return;
    const timer = setTimeout(dismiss, 8000);
    return () => clearTimeout(timer);
  }, [passes, refused]);
  const text =
    refused?.message ?? (notice?.tone === "error" ? notice.text : undefined);
  if (missed) return <MissedNotice missed={missed} />;
  // A dialog asks about that.
  if (!text || refused?.changed) return null;
  const { title } = notice ?? {};
  // An edit says what it was going to do.
  const travel =
    refused?.code.startsWith("history_") ||
    (refused?.overwrites && !lost.length);
  const anyway = refused?.anyway;
  return (
    <div className="error-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>
          {travel
            ? "Nothing was undone or redone"
            : (!refused && title) ||
              (lost.length > 1
                ? `${lost.length} of your changes were not saved`
                : "Your change was not saved")}
        </strong>
        <p>{text}</p>
        {lost.length > 0 && (
          <ul>
            {lost.map((what, i) => (
              <li key={i}>{what}</li>
            ))}
          </ul>
        )}
        {refused?.overwrites && (
          <>
            <p>
              Studio can replace it and keep it read-only. It then does not ask
              again for this file.
            </p>
            <Button type="button" onClick={() => void saveAnyway()}>
              Save anyway
            </Button>
          </>
        )}
        {anyway && (
          <Button type="button" onClick={() => void undoAnyway()}>
            {anyway.op === "undo" ? "Undo anyway" : "Redo anyway"}
          </Button>
        )}
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={dismiss}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
