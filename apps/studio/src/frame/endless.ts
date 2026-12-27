import * as React from "react";

/*
 * A component that renders itself without end, also through others, would never give the page back:
 * React goes on until the memory is full. Studio refuses to make one, but files come from anywhere.
 * React tells its hooks which component is about to render, and that is where this looks.
 */

type Fiber = {
  type: unknown;
  alternate: Fiber | null;
  /** The component whose code has the element. What is only put inside of another has the same. */
  _debugOwner?: Fiber | null;
};
type Internals = { H: unknown; A: { getOwner?(): Fiber | null } | null };

/** A tree that shows something is never as deep as that. */
const LIMIT = 200;

const depths = new WeakMap<Fiber, number>();
/** How many components of the code are around one. */
function depthOf(fiber: Fiber) {
  const path: Fiber[] = [];
  let at: Fiber | null | undefined = fiber;
  let known: number | undefined;
  for (; at; at = at._debugOwner) {
    known =
      depths.get(at) ?? (at.alternate ? depths.get(at.alternate) : undefined);
    if (known !== undefined) break;
    path.push(at);
  }
  let depth = known ?? 0;
  for (const next of path.reverse()) depths.set(next, ++depth);
  return depth;
}

const nameOf = (type: unknown): string => {
  const {
    displayName,
    name,
    render,
    type: inner,
  } = (type ?? {}) as Record<string, unknown>;
  if (typeof (displayName ?? name) === "string" && (displayName || name))
    return String(displayName || name);
  return render || inner ? nameOf(render ?? inner) : "A component";
};

/** Throws if a component is inside of itself again and again. */
export function expectEnd(fiber: Fiber) {
  if (depthOf(fiber) < LIMIT) return;
  let times = 0;
  const names: string[] = [];
  for (let at = fiber._debugOwner; at; at = at._debugOwner) {
    if (!times) names.unshift(nameOf(at.type));
    if (at.type === fiber.type) times++;
  }
  // Something deep can still be as deep as its data.
  if (times < LIMIT / 4) return;
  const name = nameOf(fiber.type);
  const others = [...names, name];
  const several = others.length > 2;
  throw new Error(
    `${name} renders itself without end${several ? `: ${others.join(" → ")}` : ""}. ${several ? "Remove one of them" : "Remove it from its own content"}.`,
  );
}

const internals = (React as unknown as Record<string, Internals | undefined>)
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
if (internals && "H" in internals) {
  let hooks = internals.H;
  let last: Fiber | null | undefined;
  Object.defineProperty(internals, "H", {
    get: () => hooks,
    set(next) {
      hooks = next;
      const fiber = next && internals.A?.getOwner?.();
      if (!fiber || fiber === last) return;
      last = fiber;
      if (typeof fiber.type === "function") expectEnd(fiber);
    },
  });
}
