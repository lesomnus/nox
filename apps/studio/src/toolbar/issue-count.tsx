import { useLayoutIssues } from "../canvas/layout-problems";
import { Glyph } from "../icons";
import { useAround } from "../state/around";
import { useBlocked } from "../state/blocked";
import { useHint } from "../state/hint";
import { useNetworkState } from "../state/network";
import { useConfigProblem } from "../state/notices";
import { useIssues } from "../state/issues";
import { groupIssues } from "../state/lint";

/** How many things the Issues panel lists. */
export function useIssueCount() {
  const { kept } = useNetworkState();
  // The person has answered the others.
  const blocked = useBlocked().filter((b) => !b.host || !kept.includes(b.host));
  return (
    groupIssues([...useIssues(), ...useLayoutIssues()]).length +
    blocked.length +
    (useHint() ? 1 : 0) +
    (useAround() ? 1 : 0) +
    (useConfigProblem() ? 1 : 0)
  );
}
/** The icon of the Issues panel, which also tells whether there are any. */
export function IssueCount() {
  const length = useIssueCount();
  return (
    <span className="issue-count" data-found={length > 0}>
      <Glyph name="alert" size={14} />
      {length > 0 && <b>{length}</b>}
    </span>
  );
}
/** What the count in front of it is about. */
export const IssueWord = () => (useIssueCount() === 1 ? "Issue" : "Issues");
