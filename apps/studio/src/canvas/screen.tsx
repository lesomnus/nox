import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onVersion } from "../client/version";
import { addressFor, screenOrigin } from "../frame/protocol";
import { hiddenNow } from "../state/aside";
import { getState, useStudio } from "../state/store";
import { dom, frameStarts, useMeasured } from "./dom";
import { followFile, adoptActive, leaveScreen, linkEvents } from "./frames";
import { useFollow } from "./follow";
import { watchLayout } from "./layout-problems";
import { FrameLink } from "./link";
import { newHeight } from "./mirror";
import { draw } from "./preview";

/**
 * The running screen at one width, in a document and an origin of its own. An edit never loads the
 * document again: the frame follows the file by itself. See `src/frame`.
 */
const Frame = memo(function Frame({
  index,
  width,
  left,
}: {
  index: number;
  width: number;
  left: number;
}) {
  const design = useStudio((s) => s.mode === "design");
  const inert = useStudio((s) => s.mode === "design" && !s.passing);
  const active = useStudio((s) => s.frame === index);
  const state = useStudio((s) => s.frameStates?.[index]);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [silent, setSilent] = useState(false);
  // The first screen. The document goes on with others by itself.
  const [src] = useState(
    () => screenOrigin(location) + addressFor(getState().model.file),
  );
  useLayoutEffect(() => {
    const link = new FrameLink(index, iframe.current!, linkEvents);
    dom.links[index] = link;
    draw();
    const timer = setTimeout(() => setSilent(!link.mirror), 15_000);
    return () => {
      clearTimeout(timer);
      link.close();
      dom.links[index] = null;
    };
  }, [index]);
  const height = () => dom.links[index]?.height ?? newHeight;
  const shown = useMeasured(() => height().shown);
  const viewport = useMeasured(() => height().viewport);
  // A page grows and shrinks with a drag in it.
  useFollow(() => {
    const { style } = dom.arts[index]!;
    const now = `${height().shown}px`;
    if (style.height !== now) style.height = now;
  });
  // 0: nothing was heard of its document yet, 1: it has another height soon, 2: it is as it will stay.
  const phase = useMeasured(() => {
    const link = dom.links[index];
    return link?.settled ? 2 : link?.drawn ? 1 : 0;
  });
  return (
    <div
      ref={(node) => {
        dom.arts[index] = node;
      }}
      className="art"
      data-frame={index}
      data-active={active}
      data-design={design || undefined}
      data-blank={phase === 0 || undefined}
      data-ready={phase === 2 || undefined}
      style={{ width, left, height: shown }}
    >
      <iframe
        ref={iframe}
        title={`Screen at ${width} pixels${state === undefined ? "" : `, ${state || "as set up"}`}`}
        src={src}
        // Without permission to replace this page or to open others. It has another origin than
        // Studio, so its own origin gives it nothing of Studio's.
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-pointer-lock"
        // Only for an app that asks for it. See `vite/isolation.ts`.
        allow="cross-origin-isolated"
        inert={inert}
        style={{ width, height: viewport }}
      />
      {silent && !phase && (
        <p className="frame-silent" role="alert">
          The screen does not load. It needs the address{" "}
          <code>{screenOrigin(location)}</code>, which this browser may not
          reach.
        </p>
      )}
    </div>
  );
});

/** Every frame with the screen in it. */
export function Artboard() {
  const edit = useStudio((s) => s.edit);
  const model = useStudio((s) => s.model);
  const frames = useStudio((s) => s.frames);
  const frame = useStudio((s) => s.frame);
  const mode = useStudio((s) => s.mode);
  const passing = useStudio((s) => s.passing);
  const opened = useStudio((s) => s.opened);
  const aside = useStudio(hiddenNow);
  const starts = frameStarts(frames);
  const screenTheme = useStudio((s) => s.screenTheme);
  const states = useStudio((s) => s.previewStates);
  const opening = useStudio((s) => s.opening);
  const shown = useStudio((s) => s.shownState);
  const frameStates = useStudio((s) => s.frameStates);
  const address = useStudio((s) => s.address);
  const shell = useStudio((s) => s.shell);
  useLayoutEffect(draw, [
    edit,
    model,
    frames,
    frame,
    mode,
    passing,
    opened,
    aside,
    screenTheme,
    states,
    opening,
    shown,
    frameStates,
    address,
    shell,
  ]);
  useLayoutEffect(adoptActive, [frame]);
  useEffect(watchLayout, []);
  useLayoutEffect(() => {
    if (mode === "design" && !passing) leaveScreen();
  }, [mode, passing]);
  useEffect(() => {
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ui-theme"],
    });
    const forget = onVersion(() => {
      for (const link of [...dom.links, dom.spare]) link?.announced();
      followFile();
      draw();
    });
    return () => {
      theme.disconnect();
      forget();
    };
  }, []);
  return frames.map((width, index) => (
    <Frame key={index} index={index} width={width} left={starts[index]} />
  ));
}
