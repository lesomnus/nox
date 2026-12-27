import { useSyncExternalStore } from "react";
import { Checkbox } from "@lesomnus/nox";
import { openGrants, type Capability, type TaskWithDrafts } from "../client";
import { openNetwork } from "../client/network";
import { Glyph } from "../icons";
import { useApp } from "../state/app";
import { getSession } from "../state/store";
import {
  certaintyOf,
  limitOf,
  NETWORK_NAMES,
  oneEach,
  permissionFor,
  wordsFor,
} from "./reach-words";

// What the person has ticked, for every button that lets the code run, wherever it is.
let ticked: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const keyOf = ({ id }: TaskWithDrafts, grant: string) => `${id} ${grant}`;
function tick(key: string, on: boolean) {
  const next = new Set(ticked);
  if (on) next.add(key);
  else next.delete(key);
  ticked = next;
  for (const notify of listeners) notify();
}
const useTicked = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    () => ticked,
  );

/** What the server still wants to hear before it lets a draft run. */
export const asksFor = (task: TaskWithDrafts): Capability[] =>
  // With this policy the code ran before anybody could say something about it.
  getSession().client.state?.policy.execution === "trusted-session"
    ? []
    : openGrants(task);

/** What the person agreed to by name, for the request that lets the code run. */
export const agreedTo = (task: TaskWithDrafts) =>
  asksFor(task)
    .map((c) => c.grant!)
    .filter((grant) => ticked.has(keyOf(task, grant)));

/** Whether something is left to tick. */
export function useUnanswered(task: TaskWithDrafts) {
  const now = useTicked();
  return asksFor(task).some((c) => !now.has(keyOf(task, c.grant!)));
}
export const TICK_FIRST = "Tick first what it may do";

/** What new code can do that the files could not before, with a tick for what has to be allowed. */
export function Reach({
  task,
  answer,
}: {
  task: TaskWithDrafts;
  /** This window decides about it. */
  answer: boolean;
}) {
  const now = useTicked();
  const { network = openNetwork } = useApp();
  const asked = answer ? asksFor(task) : [];
  const lines = oneEach(task.capabilities, wordsFor);
  // Also if the list is empty, which is when somebody would rely on it.
  const note = (
    <p className="reach-note">
      <strong>{NETWORK_NAMES[network.mode]}.</strong> {certaintyOf(network)}
    </p>
  );
  if (!lines.length)
    return (
      <div className="reach">
        <p className="reach-none">
          {/* A check mark would say that the code is right. */}
          <Glyph name={task.types.count ? "code" : "check"} size={14} />
          Uses nothing new.
        </p>
        {note}
      </div>
    );
  return (
    <div className="reach">
      <ul className="scope-list" aria-label="What this code newly does">
        {lines.map((c) => (
          <li key={wordsFor(c)} title={c.address ?? undefined}>
            <Glyph name={c.grant || c.missing ? "alert" : "add"} size={14} />
            <span>
              {wordsFor(c)}
              <small>line {c.line}</small>
            </span>
          </li>
        ))}
      </ul>
      {asked.map((c) => {
        const key = keyOf(task, c.grant!);
        const limit = limitOf(c, network);
        return (
          <label key={key} className="reach-tick">
            <Checkbox
              checked={now.has(key)}
              onChange={(e) => tick(key, e.target.checked)}
            />
            <span>
              {permissionFor(c)}
              <small>{limit ?? `line ${c.line}`}</small>
            </span>
          </label>
        );
      })}
      {note}
    </div>
  );
}
