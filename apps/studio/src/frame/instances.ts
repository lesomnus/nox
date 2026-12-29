/** What Studio reads of React's own tree, which is all that knows which component drew an element. */
export type Fiber = {
  type: unknown;
  stateNode: unknown;
  memoizedProps: Record<string, unknown> | null;
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
  alternate: Fiber | null;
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

/** The outermost of what React shows for layers, by layer. A list has the same one several times. */
export function fibersOf(container: Element, ids: ReadonlySet<string>) {
  const found = new Map<string, Fiber[]>();
  const visit = (first: Fiber | null, inside?: string) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      const { memoizedProps: props } = fiber;
      const id = props?.["data-nox-instance"] ?? props?.["data-nox-node"];
      const own = typeof id === "string" && ids.has(id) ? id : undefined;
      // A component of Nox passes its mark on to what it renders.
      if (own && own !== inside)
        found.set(own, [...(found.get(own) ?? []), fiber]);
      visit(fiber.child, own ?? inside);
    }
  };
  visit(treeOf(container)?.child ?? null);
  return found;
}

/** What the app passes to one of the uses of a component, without the mark of Studio. */
export function propsAt(container: Element, id: string, instance: number) {
  const found: Record<string, unknown>[] = [];
  const visit = (first: Fiber | null) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      const { type, memoizedProps } = fiber;
      if (
        typeof type !== "string" &&
        memoizedProps?.["data-nox-instance"] === id
      ) {
        const { "data-nox-instance": _, ...props } = memoizedProps;
        found.push(props);
        // The wrapper of `memo` passes its own on to what is inside.
        continue;
      }
      visit(fiber.child);
    }
  };
  visit(treeOf(container)?.child ?? null);
  return found[instance] ?? found[0];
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
