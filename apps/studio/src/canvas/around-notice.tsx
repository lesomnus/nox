import { Button } from "@lesomnus/nox";
import { Glyph } from "../icons";
import {
  dismissAround,
  openSetup,
  sentenceFor,
  useAroundNotice,
} from "../state/around";

/** Says once why the screens can look different than in the app. */
export function AroundNotice() {
  const around = useAroundNotice();
  if (!around) return null;
  return (
    <div
      className="away-notice network-notice"
      role="status"
      aria-label="What the app has around the screen"
    >
      <Glyph name="alert" />
      <div>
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
      </div>
    </div>
  );
}
