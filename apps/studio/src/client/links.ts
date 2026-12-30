import type { Match, Matches } from "./match";
import type { NodeRemap } from "./protocol";

type Names = Map<string, string | null>;
type Link = { from: string; to: string; nodes: Names; back: Names };
type Named = { to: string; nodes: Names };
type Step = Named | { to: string; matches: Matches };
type Follow = (id: string) => string | null;
const LIMIT = 200;
/** These hold a whole version each. */
const JUMPS = 40;

/**
 * Follows nodes across the edits of this client. Node IDs are positions, so an ID only means
 * something together with a revision.
 */
export class Links {
  private links: Link[] = [];
  private jumps: { from: string; to: string; matches: Matches }[] = [];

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

  /** Remembers a change that somebody else made. Only `trace` follows it. */
  jump(from: string, to: string, matches: Matches) {
    if (from === to) return;
    this.jumps = this.jumps.filter((j) => j.from !== from || j.to !== to);
    this.jumps.push({ from, to, matches });
    if (this.jumps.length > JUMPS) this.jumps.shift();
  }

  /**
   * Follows nodes through the changes of others as well, and tells what stayed of each. `back`
   * also goes the other way through the edits of this client.
   */
  trace(from: string, to: string, back = false) {
    const steps = this.route(from, to, (at) => [
      ...this.links.flatMap((l): Step[] =>
        l.from === at
          ? [l]
          : back && l.to === at
            ? [{ to: l.from, nodes: l.back }]
            : [],
      ),
      ...this.jumps.filter((j) => j.from === at),
    ]);
    if (!steps) return undefined;
    return (id: string): Match | null => {
      const all = { same: true, whole: true, placed: true };
      let changed: Set<string> | undefined = new Set();
      let at = id;
      for (const step of steps) {
        const match = "matches" in step ? step.matches.get(at) : undefined;
        const next = match?.to ?? ("nodes" in step && step.nodes.get(at));
        if (!next) return null;
        at = next;
        for (const key of ["same", "whole", "placed"] as const)
          all[key] &&= match?.[key] ?? true;
        if (match && !match.changed) changed = undefined;
        for (const name of match?.changed ?? []) changed?.add(name);
      }
      return { to: at, ...all, ...(changed && { changed }) };
    };
  }

  private search(
    from: string,
    to: string,
    next: (at: string) => Named[],
  ): Follow | undefined {
    const steps = this.route(from, to, next);
    return (
      steps &&
      ((id) =>
        steps.reduce<string | null>(
          (at, step) => (at === null ? null : (step.nodes.get(at) ?? null)),
          id,
        ))
    );
  }

  /** The shortest way from one revision to another. */
  private route<S extends { to: string }>(
    from: string,
    to: string,
    next: (at: string) => S[],
  ): S[] | undefined {
    const seen = new Set([from]);
    let ways: { at: string; steps: S[] }[] = [{ at: from, steps: [] }];
    while (ways.length) {
      const found = ways.find((w) => w.at === to);
      if (found) return found.steps;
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
