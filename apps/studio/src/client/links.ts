import type { NodeRemap } from "./protocol";

type Link = { from: string; to: string; nodes: Map<string, string | null> };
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
    this.links.push({
      from,
      to,
      nodes: new Map(nodes.map((n) => [n.from, n.to])),
    });
    if (this.links.length > LIMIT) this.links.shift();
  }

  /** Translates IDs of one revision to another, or undefined if the way there is unknown. */
  path(from: string, to: string): ((id: string) => string | null) | undefined {
    const seen = new Set([from]);
    let ways: { at: string; links: Link[] }[] = [{ at: from, links: [] }];
    while (ways.length) {
      const found = ways.find((w) => w.at === to);
      if (found)
        return (id) =>
          found.links.reduce<string | null>(
            (at, link) => (at === null ? null : (link.nodes.get(at) ?? null)),
            id,
          );
      ways = ways.flatMap(({ at, links }) =>
        this.links
          .filter((l) => l.from === at && !seen.has(l.to))
          .map((link) => {
            seen.add(link.to);
            return { at: link.to, links: [...links, link] };
          }),
      );
    }
    return undefined;
  }
}
