import type { Box, Look, Moved, Snapshot } from "../frame/protocol";

/**
 * An element of the screen as it was measured last. The screen has another origin, so Studio never
 * touches its elements. Positions are those inside the frame.
 */
export class FrameNode {
  parent: FrameNode | undefined;
  children: FrameNode[] = [];
  constructor(
    readonly frame: number,
    /** Its place among the elements of the page. */
    readonly index: number,
    readonly id: string | undefined,
    /** Changes during a drag, like the look. See `Mirror.follow`. */
    public box: Box,
    public look: Look,
    /** The text nodes directly inside it. */
    readonly texts: readonly string[],
    readonly empty: boolean,
    /** Where the `texts` are, if there is something else next to them. */
    readonly spots: readonly Box[] = [],
    /** Stands for a component of the app. The elements it draws are inside. */
    readonly instance = false,
  ) {}
  /** Itself or the closest element around it that is a layer. */
  layer(): FrameNode | undefined {
    return this.id ? this : this.parent?.layer();
  }
  *inside(): Generator<FrameNode> {
    yield this;
    for (const child of this.children) yield* child.inside();
  }
}

const none: readonly string[] = [];
/** The elements of one frame in document order. */
export class Mirror {
  readonly nodes: readonly FrameNode[];
  private layers = new Map<string, FrameNode[]>();
  constructor(
    readonly frame: number,
    readonly snapshot: Snapshot,
  ) {
    const nodes: FrameNode[] = [];
    const { page, boxes } = snapshot;
    // After the boxes of the elements come those of the texts in them.
    let next = page.nodes.length * 4;
    const boxAt = (at: number): Box => ({
      x: boxes[at],
      y: boxes[at + 1],
      width: boxes[at + 2],
      height: boxes[at + 3],
    });
    for (const {
      parent,
      id,
      look,
      texts,
      spots,
      empty,
      instance,
    } of page.nodes) {
      const at = nodes.length * 4;
      const places = spots
        ? Array.from({ length: spots }, () => boxAt((next += 4) - 4))
        : undefined;
      const node = new FrameNode(
        frame,
        nodes.length,
        id,
        boxAt(at),
        page.looks[look],
        texts ?? none,
        !!empty,
        places,
        instance,
      );
      node.parent = nodes[parent];
      node.parent?.children.push(node);
      nodes.push(node);
      if (!id) continue;
      const copies = this.layers.get(id);
      if (copies) copies.push(node);
      else this.layers.set(id, [node]);
    }
    this.nodes = nodes;
  }
  get revision() {
    return this.snapshot.revision;
  }
  /**
   * Takes over where some elements are during a drag. The others stay as they are until the drag
   * rests, and then a new snapshot has all of them.
   */
  follow(watched: readonly number[], { boxes, looks, slot }: Moved) {
    this.snapshot.slot = slot;
    if (boxes?.length !== watched.length * 4) return;
    watched.forEach((index, i) => {
      const node = this.nodes[index];
      const [x, y, width, height] = boxes.subarray(i * 4, i * 4 + 4);
      if (node) node.box = { x, y, width, height };
    });
    for (const [index, look] of looks ?? [])
      if (this.nodes[index]) this.nodes[index].look = look;
  }
  copies(id: string): readonly FrameNode[] {
    return this.layers.get(id) ?? [];
  }
}

/** Room for a page that keeps growing during a drag, so that its viewport need not follow. */
const GROWTH = 600;
/** How tall a frame should be while something in it is dragged. */
export function heightDuring(before: Height, content: number): Height {
  // What such a page needs shows only when nothing moves.
  if (before.fluid || before.capped) return before;
  const page = Math.ceil(content - 0.01);
  const viewport =
    page > before.viewport ? Math.min(TALLEST, page + GROWTH) : before.viewport;
  const shown =
    page <= VIEWPORT && before.shown === VIEWPORT
      ? before.shown
      : Math.min(viewport, Math.max(80, page));
  return { ...before, viewport, shown };
}

/** The viewport of a frame. Pages that are taller make the frame grow. */
export const VIEWPORT = 800;
/** A page that is taller than any real one scrolls in a frame of this height. */
export const TALLEST = 20_000;
export type Height = {
  /** The height of the document in the frame, which `100vh` stands for. */
  viewport: number;
  /** How much of it the canvas shows. */
  shown: number;
  /** How often in a row the page wanted more than it had just been given. */
  chases: number;
  /**
   * The page is as tall as its viewport, whatever that is. Its content may need less, which only
   * a smaller viewport tells.
   */
  fluid?: boolean;
  /** The page scrolls in the frame. Its height then, and when that was found out. */
  capped?: { page: number; at: number };
};
export const newHeight: Height = { viewport: VIEWPORT, shown: 80, chases: 0 };
const CHASES = 4;
const RETRY_MS = 10_000;
/** One pixel more than the page needs tells whether it takes whatever it gets. */
const spare = (page: number) => Math.min(TALLEST, page + 1);
/**
 * How tall a frame should be after a measurement. A page is shown as a whole. `100vh` would then
 * mean the height of the page, which makes a page with more than that grow without an end. Such
 * a page keeps the viewport of a device and scrolls in it. `changed` tells that the page may be
 * another one since the last time.
 */
export function heightFor(
  before: Height,
  { content, viewport, covered }: Snapshot,
  now: number,
  changed = false,
): Height {
  // Measured before the last change of the height arrived.
  if (viewport !== before.viewport) return before;
  const page = Math.ceil(content - 0.01);
  if (page <= VIEWPORT) {
    // What is fixed to the viewport needs all of it.
    const shown = covered ? VIEWPORT : Math.max(80, page);
    return { viewport: VIEWPORT, shown, chases: 0 };
  }
  const { capped, chases } = before;
  // An edit can have removed the reason.
  if (capped && (page === capped.page || now - capped.at < RETRY_MS))
    return { ...before, capped: { ...capped, page } };
  if (page <= viewport) {
    if (page < viewport)
      return { viewport: spare(page), shown: page, chases: 0 };
    // Start over with the viewport of a device. The canvas keeps its size until that is measured.
    if (changed) return { viewport: VIEWPORT, shown: before.shown, chases: 0 };
    return { viewport, shown: page, chases: 0, fluid: true };
  }
  if (page > TALLEST)
    return { viewport: TALLEST, shown: TALLEST, chases: 0, fluid: true };
  if (!capped && chases >= CHASES)
    return {
      viewport: VIEWPORT,
      shown: VIEWPORT,
      chases: 0,
      capped: { page: 0, at: now },
    };
  return { viewport: spare(page), shown: page, chases: chases + 1 };
}
