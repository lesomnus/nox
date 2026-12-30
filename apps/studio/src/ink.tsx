import { useEffect, useRef } from "react";
import type { InkSparkleProps } from "../../../src/components/ink-sparkle/ink-sparkle";

export type {
  InkSparkleCenterMotion,
  InkSparkleProps,
} from "../../../src/components/ink-sparkle/ink-sparkle";

/**
 * The ink of a press in the page of Studio, which `vite/build-part.mjs` puts in the place of the
 * one of Nox. That one gets a WebGL context for each press and drops it when a menu closes. Both
 * hold up the page, for up to half a second without a graphics card, before anything else that the
 * press does.
 */
export function InkSparkle({
  className,
  color = [1, 1, 1, 0.24],
  origin,
  duration = 617,
  loop = false,
  pressed,
  onComplete,
  style,
}: InkSparkleProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(onComplete);
  useEffect(() => void (done.current = onComplete), [onComplete]);
  const still = pressed === undefined && loop;
  useEffect(() => {
    const node = ref.current!;
    if (still) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches)
      return pressed ? undefined : done.current?.();
    if (pressed) {
      const grow = node.animate(
        { transform: ["scale(0)", "none"], opacity: [0.6, 1] },
        { duration: duration / 4, easing: "ease-out" },
      );
      return () => grow.cancel();
    }
    const fade = node.animate(
      { opacity: [1, 0] },
      { duration: duration / 4, fill: "forwards" },
    );
    fade.onfinish = () => done.current?.();
    return () => fade.cancel();
  }, [pressed, still, duration]);
  const [r, g, b, a] = color;
  const [x, y] = origin ? origin.map((at) => `${at}px`) : ["50%", "50%"];
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-ink-sparkle=""
      className={className}
      style={{
        ...{ display: "block", transformOrigin: `${x} ${y}` },
        background: `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(" ")} / ${a})`,
        ...style,
      }}
    />
  );
}
