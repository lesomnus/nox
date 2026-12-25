import type { NodeRemap } from "./protocol";

type Names = Map<string, string | null>;
type Link = { from: string; to: string; nodes: Names; back: Names };
type Step = { to: string; nodes: Names };
type Follow = (id: string) => string | null;
const LIMIT = 200;

/**
 * Follows nodes across the edits of this client. Node IDs are positions, so an ID only means
 * something together with a revision.
 */
export class Links {
  private links: Link[] = [];

  add(from: string, to: string, nodes: NodeRemap[]) {
    if (from === to) return;
    this.links = this.links.filter((l) => l.from !== from || l.to !== to);
    const back: Names = new Map();
    for (const n of nodes) if (n.to !== null) back.set(n.to, n.from);
    this.links.push({
      from,
      to,
      nodes: new Map(nodes.map((n) => [n.from, n.to])),
      back,
    });
    if (this.links.length > LIMIT) this.links.shift();
  }

  /** Translates IDs of one revision to a later one, or undefined if the way there is unknown. */
  path(from: string, to: string) {
    return this.search(from, to, (at) =>
      this.links.filter((l) => l.from === at),
    );
  }

  /** Like `path`, but also goes back, such as from one position of a drag to the next. */
  between(from: string, to: string) {
    return this.search(from, to, (at) =>
      this.links.flatMap((l) =>
        l.from === at
          ? [l]
          : l.to === at
            ? [{ to: l.from, nodes: l.back }]
            : [],
      ),
    );
  }

  private search(
    from: string,
    to: string,
    next: (at: string) => Step[],
  ): Follow | undefined {
    const seen = new Set([from]);
    let ways: { at: string; steps: Step[] }[] = [{ at: from, steps: [] }];
    while (ways.length) {
      const found = ways.find((w) => w.at === to);
      if (found)
        return (id) =>
          found.steps.reduce<string | null>(
            (at, step) => (at === null ? null : (step.nodes.get(at) ?? null)),
            id,
          );
      ways = ways.flatMap(({ at, steps }) =>
        next(at)
          .filter((step) => !seen.has(step.to))
          .map((step) => {
            seen.add(step.to);
            return { at: step.to, steps: [...steps, step] };
          }),
      );
    }
    return undefined;
  }
}
