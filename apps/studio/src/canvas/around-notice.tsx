import { Button } from "@lesomnus/nox";
import type { Around } from "../client/around";
import { dismissAround, openSetup, sentenceFor } from "../state/around";

/** Says once why the screens can look different than in the app. */
export function AroundNotice({ around }: { around: Around }) {
  return (
    <>
      <strong>The screen can look different than in the app</strong>
      <p>{sentenceFor(around)} A setup file gives it to them.</p>
      <div className="network-actions">
        <Button type="button" onClick={openSetup}>
          Create a setup file…
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => dismissAround(around)}
        >
          Not now
        </Button>
      </div>
    </>
  );
}
