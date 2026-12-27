import { useState } from "react";
import { Button, ScrollArea } from "@lesomnus/nox";
import { reveal } from "../canvas/view";
import { Glyph } from "../icons";
import { iconOf } from "../layers/row";
import { appInfo } from "../state/app";
import { useIssues, useProblems } from "../state/issues";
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

/** What to finish before the screen is used, linked to the layers. */
export function IssuesPanel() {
  const issues = useIssues();
  const state = useStudio((s) => s);
  const problems = useProblems();
  const locked = useStudio(isStill);
  /** The issue whose fix is being looked at. */
  const [review, setReview] = useState<string>();
  const { notices } = appInfo();
  return (
    <ScrollArea scrollbarLabel="Scroll issues">
      {issues.length + problems.length + notices.length ? (
        <ul className="issues">
          {notices.map((notice) => (
            <li key={notice} data-notice="">
              <Glyph name="alert" size={14} />
              <span>{notice}</span>
              <small>project</small>
            </li>
          ))}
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
