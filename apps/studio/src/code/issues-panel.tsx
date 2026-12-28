import { useState } from "react";
import { Button, ScrollArea } from "@lesomnus/nox";
import { HostName } from "../canvas/network-notice";
import { readHost } from "../client/host-name";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import { iconOf } from "../layers/row";
import { appInfo } from "../state/app";
import { openSetup, sentenceFor, useAround } from "../state/around";
import { dismissBlocked, useBlocked } from "../state/blocked";
import { dismissHint, useHint } from "../state/hint";
import { useIssues, useProblems } from "../state/issues";
import {
  askAgain,
  askNetwork,
  keepBlocked,
  useNetworkState,
} from "../state/network";
import type { Issue } from "../state/lint";
import {
  isStill,
  layerById,
  runCode,
  select,
  setMode,
  useStudio,
} from "../state/store";
import { CodeReview } from "./code-review";
import { showCode } from "./reveal";

const keyOf = ({ layer, line, message }: Issue) =>
  `${layer} ${line} ${message}`;

const whatIs = (host: string) => {
  const { about } = readHost(host);
  return about ? ` It is ${about}.` : "";
};

/** What to finish before the screen is used, linked to the layers. */
export function IssuesPanel() {
  const issues = useIssues();
  const state = useStudio((s) => s);
  const problems = useProblems();
  const locked = useStudio(isStill);
  /** The issue whose fix is being looked at. */
  const [review, setReview] = useState<string>();
  const { notices } = appInfo();
  const blocked = useBlocked();
  const { kept } = useNetworkState();
  const hint = useHint();
  const around = useAround();
  return (
    <ScrollArea scrollbarLabel="Scroll issues">
      {hint ||
      around ||
      issues.length + problems.length + notices.length + blocked.length ? (
        <ul className="issues">
          {notices.map((notice) => (
            <li key={notice} data-notice="">
              <Glyph name="alert" size={14} />
              <span>{notice}</span>
              <small>project</small>
            </li>
          ))}
          {hint && (
            <li data-notice="">
              <Glyph name="alert" size={14} />
              <span>{hint}</span>
              <small>project</small>
              <Button
                type="button"
                className="issue-fix"
                aria-label="Dismiss the hint"
                onClick={() => dismissHint(hint)}
              >
                Dismiss
              </Button>
            </li>
          )}
          {around && (
            <li data-notice="">
              <Glyph name="alert" size={14} />
              <span>{sentenceFor(around)}</span>
              <small>project</small>
              <Button
                type="button"
                variant="outline"
                className="issue-fix"
                onClick={openSetup}
              >
                Create a setup file…
              </Button>
            </li>
          )}
          {problems.map(({ message, line }, index) => (
            <li key={"problem" + index} data-problem="">
              <button
                type="button"
                data-nox-focus-ring="inset"
                onClick={() => showCode(line ?? 1)}
              >
                <Glyph name="alert" size={14} />
                <span>{message}</span>
                {line && <small>line {line}</small>}
              </button>
            </li>
          ))}
          {blocked.map(({ to, host }) => (
            <li key={`blocked ${to}`} data-blocked="">
              <Glyph name="lock" size={14} />
              <span>
                The screen tried to reach{" "}
                {host ? <HostName host={host} explained={false} /> : to}, which
                the frame policy blocks.{host && whatIs(host)}
              </span>
              <small>network</small>
              {host ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="issue-fix"
                    aria-label={`Allow this host: ${host}`}
                    onClick={() => askNetwork({ allow: [host] })}
                  >
                    Allow this host
                  </Button>
                  {kept.includes(host) ? (
                    <Button
                      type="button"
                      className="issue-fix"
                      aria-label={`Kept blocked. Ask again: ${host}`}
                      onClick={() => askAgain(host)}
                    >
                      Kept blocked. Ask again
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      className="issue-fix"
                      aria-label={`Keep blocked: ${host}`}
                      onClick={() => keepBlocked([host])}
                    >
                      Keep blocked
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  type="button"
                  className="issue-fix"
                  aria-label={`Dismiss: ${to}`}
                  onClick={() => dismissBlocked(to)}
                >
                  Dismiss
                </Button>
              )}
            </li>
          ))}
          {issues.map((issue, index) => {
            const { layer: id, line, message, fix } = issue;
            const layer = id ? layerById(state, id) : undefined;
            const key = keyOf(issue);
            // With the index as its key, a button that is pressed would go on as that of the next
            // issue when this one goes away.
            const same = issues.slice(0, index).filter((i) => keyOf(i) === key);
            return (
              <li
                key={`${key} ${same.length}`}
                data-fixable={!!fix || undefined}
              >
                <button
                  type="button"
                  data-nox-focus-ring="inset"
                  onClick={() => {
                    if (!layer) return showCode(line);
                    setMode("design");
                    select(layer.id);
                    reveal(layer.id);
                  }}
                >
                  <Glyph name={layer ? iconOf(layer) : "code"} size={14} />
                  <span>{message}</span>
                  <small>line {line}</small>
                </button>
                {fix && (
                  <Button
                    type="button"
                    variant="outline"
                    className="issue-fix"
                    disabled={locked}
                    aria-label={`${fix.label}: ${message}`}
                    aria-expanded={fix.lines ? review === key : undefined}
                    onClick={() => {
                      if (!fix.lines)
                        return void runCode(fix.commands, fix.summary);
                      setReview(review === key ? undefined : key);
                    }}
                  >
                    {fix.label}
                  </Button>
                )}
                {fix?.lines && review === key && (
                  <CodeReview
                    lines={fix.lines}
                    onCancel={() => setReview(undefined)}
                    onApply={() => {
                      setReview(undefined);
                      void runCode(fix.commands, fix.summary);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="panel-empty">
          No issues. Labels, IDs, alternative text, handlers, nesting and
          imports are checked after every change.
        </p>
      )}
    </ScrollArea>
  );
}
