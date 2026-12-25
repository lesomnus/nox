/** What Studio reads of React's own tree, which is all that knows which component drew an element. */
type Fiber = {
  type: unknown;
  stateNode: unknown;
  memoizedProps: Record<string, unknown> | null;
  child: Fiber | null;
  sibling: Fiber | null;
};
/** One component on the screen. Its elements have the same `key`. */
export type Instance = { id: string; key: object };

/** An element that a component begins with has the IDs of its layers here, for style sheets. */
export const ROOTS = "data-nox-root";

function treeOf(container: Element): Fiber | undefined {
  const key = Object.keys(container).find((k) =>
    k.startsWith("__reactContainer$"),
  );
  const root = key && (container as unknown as Record<string, Fiber>)[key];
  // The container can point to the tree before the last one. The root knows the current one.
  return root
    ? (root.stateNode as { current?: Fiber } | null)?.current
    : undefined;
}

/**
 * The components of the app that each element belongs to, from the outside in. Most of them do not
 * pass the mark they get on to their element, so only the element they begin with can stand for them.
 */
export function instancesIn(container: Element) {
  const found = new Map<Element, Instance[]>();
  const visit = (first: Fiber | null, around: Instance[]) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      const { type, stateNode, memoizedProps } = fiber;
      if (typeof type === "string" && stateNode instanceof Element) {
        if (around.length) found.set(stateNode, around);
        visit(fiber.child, []);
        continue;
      }
      const id =
        typeof type === "string" || !memoizedProps
          ? undefined
          : memoizedProps["data-nox-instance"];
      visit(
        fiber.child,
        typeof id === "string" ? [...around, { id, key: fiber }] : around,
      );
    }
  };
  const root = treeOf(container);
  if (root) visit(root.child, []);
  for (const node of document.querySelectorAll(`[${ROOTS}]`))
    if (!found.has(node)) node.removeAttribute(ROOTS);
  for (const [node, instances] of found) {
    const ids = instances.map((i) => i.id).join(" ");
    if (node.getAttribute(ROOTS) !== ids) node.setAttribute(ROOTS, ids);
  }
  return found;
}
