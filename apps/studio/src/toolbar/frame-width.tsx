import { useState } from "react";
import { Button, SegmentedControl } from "@lesomnus/nox";
import { fitWhenLoaded } from "../canvas/view";
import { Glyph } from "../icons";
import { frameWidths } from "../state/queries";
import { getState, setFrames, setState, useStudio } from "../state/store";

export const presets = [320, 480, 960];
/** One frame, or one for every preset width. All of them can be edited. */
export function toggleCompare() {
  const { frames, frameWidth, frameStates } = getState();
  const several = frames.length > 1 && !frameStates;
  setFrames(
    several
      ? [frameWidth]
      : [...new Set([...presets, frameWidth])].sort((a, b) => a - b),
  );
  // After the frames are there.
  requestAnimationFrame(fitWhenLoaded);
}
/** Container widths to test a screen at. `plain` leaves the presets to a menu. */
export function FrameWidth({ plain = false }: { plain?: boolean }) {
  const width = useStudio((s) => s.frameWidth);
  const several = useStudio((s) => s.frames.length > 1 && !s.frameStates);
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    const next = Math.round(Number(draft));
    if (draft && Number.isFinite(next))
      setState({
        frameWidth: Math.max(frameWidths.min, Math.min(frameWidths.max, next)),
      });
    setDraft(undefined);
  };
  return (
    <div className="frame-width">
      {!plain && (
        <SegmentedControl
          label="Frame width"
          size="compact"
          value={presets.includes(width) ? String(width) : "custom"}
          options={presets.map((value) => ({
            value: String(value),
            label: String(value),
          }))}
          onChange={(value) => setState({ frameWidth: Number(value) })}
        />
      )}
      <label data-custom={!presets.includes(width)}>
        <input
          type="number"
          aria-label="Custom frame width"
          min={frameWidths.min}
          max={frameWidths.max}
          value={draft ?? width}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(undefined);
          }}
        />
        px
      </label>
      {!plain && (
        <Button
          type="button"
          className="icon-button"
          aria-label="Compare widths"
          aria-pressed={several}
          title="Show the screen at 320, 480 and 960 side by side"
          onClick={toggleCompare}
        >
          <Glyph name="frames" />
        </Button>
      )}
    </div>
  );
}
