import { expect, it } from "vitest";
import { placeBeside, roomFor } from "./anchored";

const pane = { width: 800, height: 600 };
const box = { width: 300, height: 200 };
const at = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const side = (rect: ReturnType<typeof at>, now?: "below" | "above") =>
  placeBeside(rect, box, pane, 32, now)?.side;

it("goes to the first side with room", () => {
  expect(side(at(100, 100, 200, 100))).toBe("below");
  expect(side(at(100, 350, 200, 200))).toBe("above");
  expect(side(at(100, 60, 200, 500))).toBe("right");
  expect(side(at(450, 60, 300, 500))).toBe("left");
  expect(side(at(100, 60, 600, 500))).toBeUndefined();
  // It stays where it is as long as that works.
  expect(side(at(100, 300, 200, 50), "above")).toBe("above");
});

it("comes closer before it changes to a worse place", () => {
  // 20 pixels are too few for the first distance.
  expect(placeBeside(at(50, 60, 700, 318), box, pane, 32)).toEqual({
    side: "below",
    left: 50,
    top: 388,
  });
});

it("tells how far to move what leaves no room", () => {
  const large = at(100, 60, 600, 500);
  const { x, y } = roomFor(large, box, pane)!;
  const moved = at(100 + x, 60 + y, 600, 500);
  expect(placeBeside(moved, box, pane, 32)).toBeDefined();
  expect(roomFor(large, { width: 300, height: 900 }, pane)).toBeUndefined();
});
