import type { ComponentInfo } from "./component";
import { contentProblem, htmlInfo } from "./html";

/** An element as an editor sees it. Unknown props hold any other value. */
export type ScreenNode = {
  /** Catalog name, HTML tag, or `text` for literal text. Empty for any other component. */
  name: string;
  /** What a person calls it, if not by that name. */
  title?: string;
  /** The tag of HTML that a component of the app renders around everything else. */
  root?: string;
  props?: Readonly<Record<string, unknown>>;
  children?: readonly ScreenNode[];
  /** Elements passed through named slots. */
  slots?: Readonly<Record<string, readonly ScreenNode[]>>;
};
export type Problem = {
  /** Child indexes, or slot names followed by an index, from the root. */
  path: readonly (string | number)[];
  message: string;
};

export function rules(infos: Readonly<Record<string, ComponentInfo>>) {
  const info = (name: string): ComponentInfo | undefined =>
    Object.hasOwn(infos, name) ? infos[name] : undefined;
  const tagOf = ({ name, root }: ScreenNode) => root ?? name;
  const titleOf = ({ name, title }: ScreenNode) => title ?? name;
  const interactive = (node: ScreenNode) =>
    !!htmlInfo(tagOf(node))?.interactive ||
    !!info(node.name)?.interactive ||
    (node.name === "Section" && node.props?.as === "button");
  const isForm = (node: ScreenNode) =>
    tagOf(node) === "form" ||
    node.name === "CommentComposer" ||
    (node.name === "Form" && node.props?.as !== "fieldset");
  /** Whether controls go into it, so that it cannot be in one either. */
  const holdsControls = (node: ScreenNode) => !!info(node.name)?.controls;
  const isNox = ({ name }: ScreenNode) => !!info(name) || name === "text";

  /**
   * Why HTML does not allow a node somewhere inside these ancestors, whatever is in between. The
   * edit server has the same rules in `nesting.rs`.
   */
  function insideProblem(
    node: ScreenNode,
    path: readonly ScreenNode[],
  ): string | undefined {
    const tag = tagOf(node);
    const title = titleOf(node);
    if (tag === "form" && path.some((a) => tagOf(a) === "form"))
      return "A form cannot be inside another form.";
    if (node.name === "CommentComposer" && path.some(isForm))
      return `${title} is a form, and a form cannot be inside another form.`;
    // A link holds what the element around it does.
    let around = path.length - 1;
    while (around >= 0 && path[around].name === "a") around--;
    if (around >= 0 && around < path.length - 1) {
      const problem = contentProblem(
        tag,
        path[around].name,
        isNox(node),
        title,
      );
      if (problem) return problem;
    }
    const is = htmlInfo(tag)?.is;
    if (is?.includes("flow") && !is.includes("phrasing")) {
      const edge = [...path]
        .reverse()
        .find((a) => ["p", "button", "td", "th", "caption"].includes(tagOf(a)));
      if (edge && tagOf(edge) === "p")
        return tag === "p"
          ? "A p cannot be inside another p."
          : `${title} cannot be inside a p, which ends where a block begins.`;
    }
    if (interactive(node) || holdsControls(node)) {
      const outer = [...path].reverse().find(interactive);
      if (outer)
        return `${title} cannot be inside ${titleOf(outer)}. A control cannot contain another control.`;
    }
    return undefined;
  }
  /** Why HTML does not allow a node directly inside the last of these ancestors. */
  function htmlProblem(
    node: ScreenNode,
    path: readonly ScreenNode[],
    slot = "children",
  ): string | undefined {
    const parent = path.at(-1);
    const direct =
      slot === "children" && parent
        ? contentProblem(tagOf(node), parent.name, isNox(node), titleOf(node))
        : undefined;
    return direct ?? insideProblem(node, path);
  }

  /**
   * Why a component cannot be placed, or undefined when it can. Ancestors run
   * from the outermost to the direct parent.
   */
  function nestingProblem(
    child: ScreenNode | string,
    ancestors: readonly (ScreenNode | string)[],
    slot = "children",
  ): string | undefined {
    const node = typeof child === "string" ? { name: child } : child;
    const path = ancestors.map((a) =>
      typeof a === "string" ? { name: a } : a,
    );
    const parent = path.at(-1);
    const target = info(node.name);
    if (target?.parents && parent && !target.parents.includes(parent.name))
      return `${node.name} belongs directly inside ${target.parents.join(" or ")}.`;
    const container = parent && info(parent.name);
    if (container) {
      const accepts = container.slots[slot]?.accepts;
      // Elements in a value of the app, such as the header of a column.
      if (!accepts && container.bindings[slot]) return htmlProblem(node, path);
      if (!accepts)
        return slot === "children"
          ? `${parent.name} has no children.`
          : `${parent.name} has no ${slot} slot.`;
      if (accepts !== "any" && !accepts.includes(node.name))
        return `The ${slot} of ${parent.name} can only hold ${accepts.join(", ")}.`;
    }
    return htmlProblem(node, path, slot);
  }

  const textOf = (node: ScreenNode): boolean =>
    node.name === "text" ||
    !!node.props?.label ||
    (node.name !== "Icon" && !!node.children?.some(textOf));

  /** Problems an editor can show before the screen is saved. */
  function lintScreen(root: ScreenNode): Problem[] {
    const problems: Problem[] = [];
    function visit(
      node: ScreenNode,
      ancestors: readonly ScreenNode[],
      path: readonly (string | number)[],
      slot?: string,
    ) {
      const report = (message: string) => problems.push({ path, message });
      const nesting = nestingProblem(node, ancestors, slot);
      if (nesting) report(nesting);
      const target = info(node.name);
      const props = node.props ?? {};
      if (target) {
        for (const [name, field] of Object.entries(target.props))
          if (
            field.required &&
            !Object.hasOwn(props, name) &&
            // Reported below as a missing connection or missing content.
            !target.bindings[name] &&
            !target.slots[name]
          )
            report(`${node.name} needs ${name}.`);
        for (const group of [target.bindings, target.events])
          for (const [name, value] of Object.entries(group))
            if (value.required && !Object.hasOwn(props, name))
              report(`Connect ${name} of ${node.name} in the app.`);
        for (const [name, rule] of Object.entries(target.slots)) {
          // A slot can also hold an expression that an editor cannot inspect.
          if (Object.hasOwn(props, name)) continue;
          const content =
            (name === "children" ? node.children : node.slots?.[name]) ?? [];
          if (content.length < (rule.min ?? (rule.required ? 1 : 0)))
            report(`${node.name} needs content in ${name}.`);
          if (rule.max !== undefined && content.length > rule.max)
            report(`${node.name} takes at most ${rule.max} in ${name}.`);
        }
      }
      if (
        ["Button", "LinkButton", "button"].includes(node.name) &&
        node.children?.some((child) => child.name === "Icon") &&
        !node.children.some(textOf) &&
        !props["aria-label"] &&
        !props["aria-labelledby"]
      )
        report("An icon-only button needs an aria-label.");
      const inside = [...ancestors, node];
      node.children?.forEach((child, i) => visit(child, inside, [...path, i]));
      for (const [name, nodes] of Object.entries(node.slots ?? {}))
        nodes.forEach((child, i) =>
          visit(child, inside, [...path, name, i], name),
        );
    }
    visit(root, [], []);
    return problems;
  }
  return { nestingProblem, htmlProblem, insideProblem, lintScreen };
}
