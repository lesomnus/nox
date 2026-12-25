import { useState } from "react";
import { SegmentedControl } from "@lesomnus/nox";
import { setState, useStudio } from "../state/store";

export const presets = [320, 480, 960];
/** Container widths to test a screen at. */
export function FrameWidth() {
  const width = useStudio((s) => s.frameWidth);
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    const next = Math.round(Number(draft));
    if (draft && Number.isFinite(next))
      setState({ frameWidth: Math.max(160, Math.min(2560, next)) });
    setDraft(undefined);
  };
  return (
    <div className="frame-width">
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
      <label data-custom={!presets.includes(width)}>
        <input
          type="number"
          aria-label="Custom frame width"
          min={160}
          max={2560}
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
    </div>
  );
}
