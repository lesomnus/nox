import { Button } from "@lesomnus/nox";

/** The lines an edit writes, for somebody to look at before they are in the file. */
export function CodeReview({
  lines,
  busy,
  onApply,
  onCancel,
}: {
  lines: readonly string[];
  busy?: boolean;
  onApply: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="code-review" role="group" aria-label="Code to add">
      <pre>
        {lines.map((line, i) => (
          <code key={i}>{line}</code>
        ))}
      </pre>
      <div>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="solid" disabled={busy} onClick={onApply}>
          Apply
        </Button>
      </div>
    </div>
  );
}
