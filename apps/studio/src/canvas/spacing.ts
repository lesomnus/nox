import type { Rect } from "../state/store";
import { bottom, rectOf, right, union } from "./dom";

export type Axis = "x" | "y";
export type Side = "top" | "right" | "bottom" | "left";
export type SpacingRegions = {
  padding: { side: Side; rect: Rect }[];
  gaps: { axis: Axis; rect: Rect }[];
};
const px = (value: string) => parseFloat(value) || 0;

/** Children that take part in the parent's layout, with their bounds. */
export function flowChildren(parent: Element) {
  return [...parent.children]
    .filter((child) => {
      const { position, display } = getComputedStyle(child);
      return (
        position !== "absolute" && position !== "fixed" && display !== "none"
      );
    })
    .map((node) => ({ node, rect: rectOf(node) }));
}
export function flowAxis(parent: Element): Axis {
  const { display, flexDirection } = getComputedStyle(parent);
  if (display.includes("grid")) return "x";
  return display.includes("flex") && flexDirection.startsWith("row")
    ? "x"
    : "y";
}
/** Consecutive children that share a row (or a column, on the y axis). */
export function flowLines(rects: Rect[], axis: Axis) {
  const lines: Rect[][] = [];
  for (const rect of rects) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    const continues =
      last &&
      (axis === "x"
        ? rect.x >= right(last) - 0.5
        : rect.y >= bottom(last) - 0.5);
    if (line && continues) line.push(rect);
    else lines.push([rect]);
  }
  return lines;
}

/** Bounds of an element's padding and of the gaps between its children. */
export function spacingRegions(node: Element): SpacingRegions {
  const style = getComputedStyle(node);
  const outer = rectOf(node);
  const inner = {
    x: outer.x + px(style.borderLeftWidth),
    y: outer.y + px(style.borderTopWidth),
    width: outer.width - px(style.borderLeftWidth) - px(style.borderRightWidth),
    height:
      outer.height - px(style.borderTopWidth) - px(style.borderBottomWidth),
  };
  const [top, end, foot, start] = [
    px(style.paddingTop),
    px(style.paddingRight),
    px(style.paddingBottom),
    px(style.paddingLeft),
  ];
  const content = {
    x: inner.x + start,
    y: inner.y + top,
    width: Math.max(0, inner.width - start - end),
    height: Math.max(0, inner.height - top - foot),
  };
  const padding: SpacingRegions["padding"] = [
    { side: "top", rect: { ...inner, height: top } },
    { side: "bottom", rect: { ...inner, y: bottom(content), height: foot } },
    { side: "left", rect: { ...content, x: inner.x, width: start } },
    { side: "right", rect: { ...content, x: right(content), width: end } },
  ];
  const gaps: SpacingRegions["gaps"] = [];
  const columnGap = px(style.columnGap);
  const rowGap = px(style.rowGap);
  if (style.display.includes("grid")) {
    const tracks = (value: string) =>
      value === "none" ? [] : value.split(" ").map(px);
    let x = content.x;
    for (const width of tracks(style.gridTemplateColumns).slice(0, -1)) {
      x += width;
      gaps.push({ axis: "x", rect: { ...content, x, width: columnGap } });
      x += columnGap;
    }
    let y = content.y;
    for (const height of tracks(style.gridTemplateRows).slice(0, -1)) {
      y += height;
      gaps.push({ axis: "y", rect: { ...content, y, height: rowGap } });
      y += rowGap;
    }
  } else if (style.display.includes("flex")) {
    const axis = flowAxis(node);
    const lines = flowLines(
      flowChildren(node).map((c) => c.rect),
      axis,
    );
    // Extra free space from justify is not part of the gap; center on it.
    const between = (from: number, to: number, gap: number) =>
      (from + to - gap) / 2;
    lines.forEach((line, i) => {
      const extent = lines.length > 1 ? union(line) : content;
      for (let j = 1; j < line.length; j++) {
        const [a, b] = [line[j - 1], line[j]];
        gaps.push(
          axis === "x"
            ? {
                axis,
                rect: {
                  x: between(right(a), b.x, columnGap),
                  y: extent.y,
                  width: columnGap,
                  height: extent.height,
                },
              }
            : {
                axis,
                rect: {
                  x: extent.x,
                  y: between(bottom(a), b.y, rowGap),
                  width: extent.width,
                  height: rowGap,
                },
              },
        );
      }
      if (!i) return;
      const [above, below] = [union(lines[i - 1]), union(line)];
      gaps.push(
        axis === "x"
          ? {
              axis: "y",
              rect: {
                ...content,
                y: between(bottom(above), below.y, rowGap),
                height: rowGap,
              },
            }
          : {
              axis: "x",
              rect: {
                ...content,
                x: between(right(above), below.x, columnGap),
                width: columnGap,
              },
            },
      );
    });
  }
  return { padding, gaps };
}

/** Position among siblings for a point, in reading order across lines. */
export function flowIndex(
  rects: Rect[],
  axis: Axis,
  point: { x: number; y: number },
) {
  return rects.filter((r) =>
    axis === "x"
      ? bottom(r) < point.y || (r.y <= point.y && r.x + r.width / 2 < point.x)
      : right(r) < point.x || (r.x <= point.x && r.y + r.height / 2 < point.y),
  ).length;
}
/** A line between siblings where a dropped element would land. */
export function flowLine(
  parent: Element,
  rects: Rect[],
  axis: Axis,
  index: number,
): Rect {
  const before = rects[index - 1];
  const after = rects[index];
  const box = rectOf(parent);
  if (!before && !after) return { ...box, height: 0 };
  if (axis === "x") {
    const sameLine = before && after && after.x >= right(before) - 0.5;
    const near = sameLine || !after ? before : after;
    const x = sameLine
      ? (right(before) + after.x) / 2
      : near === before
        ? right(before) + 2
        : after.x - 2;
    return { x, y: near.y, width: 0, height: near.height };
  }
  const y =
    before && after
      ? (bottom(before) + after.y) / 2
      : before
        ? bottom(before) + 2
        : after.y - 2;
  const extent = union(rects);
  return { x: extent.x, y, width: extent.width, height: 0 };
}
