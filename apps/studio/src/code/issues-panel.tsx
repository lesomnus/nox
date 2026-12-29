import { useState } from "react";
import { Button, ScrollArea } from "@lesomnus/nox";
import { useLayoutIssues } from "../canvas/layout-problems";
import { aboutPlace, HostName } from "../canvas/network-notice";
import { wordsOf } from "../client/blocked-kinds";
import { placeIn } from "../client/config-problem";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import { iconOf } from "../layers/row";
import { appInfo } from "../state/app";
import { openSetup, sentenceFor, useAround } from "../state/around";
import { dismissBlocked, useBlocked } from "../state/blocked";
import { dismissHint, useHint } from "../state/hint";
import { useIssues, useProblems } from "../state/issues";
import { useConfigProblem } from "../state/notices";
import {
  askAgain,
  askNetwork,
  keepBlocked,
  useNetworkState,
} from "../state/network";
import { groupIssues, type Issue } from "../state/lint";
import {
  isStill,
  layerById,
  nameOfLayer,
  runCode,
  select,
  setMode,
  useStudio,
} from "../state/store";
import { CodeReview } from "./code-review";
import { showCode } from "./reveal";

const keyOf = ({ layer, line, message }: Issue) =>
  `${layer} ${line} ${message}`;

/** What to finish before the screen is used, linked to the layers. */
export function IssuesPanel() {
  const code = useIssues();
  const layout = useLayoutIssues();
  const issues = [...code, ...layout];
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
  const mistake = useConfigProblem();
  /** One place, which only says what is wrong if no heading does. */
  function entry(issue: Issue, index = 0, all: readonly Issue[] = [issue]) {
    const { layer: id, line, message, fix, show } = issue;
    const layer = id ? layerById(state, id) : undefined;
    const key = keyOf(issue);
    // With the index as its key, a button that is pressed would go on as that of the next issue
    // when this one goes away.
    const same = all.slice(0, index).filter((i) => keyOf(i) === key);
    const text = all.length > 1 && layer ? nameOfLayer(layer) : message;
    return (
      <li key={`${key} ${same.length}`} data-fixable={!!fix || undefined}>
        <button
          type="button"
          data-nox-focus-ring="inset"
          onClick={() => {
            if (show) return show();
            if (!layer) return showCode(line);
            setMode("design");
            select(layer.id);
            reveal(layer.id);
          }}
        >
          <Glyph name={layer ? iconOf(layer) : "code"} size={14} />
          <span>{text}</span>
          <small>line {line}</small>
        </button>
        {fix && (
          <Button
            type="button"
            variant="outline"
            className="issue-fix"
            disabled={locked}
            aria-label={`${fix.label}: ${message}${all.length > 1 ? ` Line ${line}` : ""}`}
            aria-expanded={fix.lines ? review === key : undefined}
            onClick={() => {
              if (!fix.lines) return void runCode(fix.commands, fix.summary);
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
  }
  return (
    <ScrollArea scrollbarLabel="Scroll issues">
      {hint ||
      around ||
      mistake ||
      issues.length + problems.length + notices.length + blocked.length ? (
        <ul className="issues">
          {notices.map((notice) => (
            <li key={notice} data-notice="">
              <Glyph name="alert" size={14} />
              <span>{notice}</span>
              <small>project</small>
            </li>
          ))}
          {mistake && (
            <li data-notice="">
              <Glyph name="alert" size={14} />
              <span>
                {placeIn(mistake)}: {mistake.message} Studio goes on with the
                last settings that worked.
              </span>
              <small>project</small>
            </li>
          )}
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
          {blocked.map(({ to, host, kinds }) => (
            <li key={`blocked ${to}`} data-blocked="">
              <Glyph name="lock" size={14} />
              <span>
                This screen wants to load{" "}
                {wordsOf({ host, kinds }) ?? "something"} from{" "}
                {host ? <HostName host={host} explained={false} /> : to}, which
                is blocked.
                {host &&
                  aboutPlace({ host, kinds: [] }) &&
                  ` It is ${aboutPlace({ host, kinds: [] })}.`}
              </span>
              <small>network</small>
              {host ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="issue-fix"
                    aria-label={`Allow ${host}`}
                    onClick={() => askNetwork({ allow: [host] })}
                  >
                    Allow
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
          {groupIssues(issues).map(({ message, issues: [first, ...more] }) =>
            more.length ? (
              <li key={message} data-group="">
                <p>
                  <Glyph name="alert" size={14} />
                  <span>{message}</span>
                  <small>{more.length + 1} places</small>
                </p>
                <ul aria-label={message}>{[first, ...more].map(entry)}</ul>
              </li>
            ) : (
              entry(first)
            ),
          )}
        </ul>
      ) : (
        <p className="panel-empty">
          No issues. Labels, IDs, alternative text, handlers, nesting, imports
          and the layout at the widths on the canvas are checked after every
          change.
        </p>
      )}
    </ScrollArea>
  );
}
