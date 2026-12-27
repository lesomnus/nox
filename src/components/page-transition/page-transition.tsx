import type { ComponentProps, CSSProperties, ElementType } from "react";
import { flushSync } from "react-dom";
import "./page-transition.css";

export type PageTransitionDirection = "forward" | "back";

export type PageTransitionProps = ComponentProps<"div"> & {
  /** A stable CSS identifier, unique among simultaneously mounted regions. */
  name?: string;
  /** An existing container that forwards style and data attributes to the DOM. */
  as?: ElementType;
};

export function PageTransition({
  name = "content",
  as: Container = "div",
  style,
  ...props
}: PageTransitionProps) {
  return (
    <Container
      {...props}
      data-nox-page={name}
      style={
        { ...style, "--nox-page-name": `nox-page-${name}` } as CSSProperties
      }
    />
  );
}

export function supportsPageTransition(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    typeof CSS !== "undefined" &&
    CSS.supports("selector(:active-view-transition-type(nox-forward))") &&
    CSS.supports("view-transition-class", "nox-page")
  );
}

/** Pass these types to the host when it owns the view transition. */
export function pageTransitionTypes(
  direction: PageTransitionDirection,
): string[] | false {
  if (
    !supportsPageTransition() ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return false;
  return [`nox-${direction}`];
}

/** Commit a synchronous React state change between the two snapshots. */
export async function startPageTransition(
  direction: PageTransitionDirection,
  update: () => void,
): Promise<void> {
  const types = pageTransitionTypes(direction);
  if (!types || !document.querySelector("[data-nox-page]")) {
    update();
    return;
  }
  const transition = document.startViewTransition({
    types,
    update: () => flushSync(update),
  });
  await transition.finished;
}
