import { Glyph } from "../icons";
import { useBlocked } from "../state/blocked";
import { useIssues } from "../state/issues";

/** The icon of the Issues panel, which also tells whether there are any. */
export function IssueCount() {
  const length = useIssues().length + useBlocked().length;
  return (
    <span className="issue-count" data-found={length > 0}>
      <Glyph name="alert" size={14} />
      {length > 0 && <b>{length}</b>}
    </span>
  );
}
