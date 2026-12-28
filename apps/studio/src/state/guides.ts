import { load, save } from "./persist";
import { getState, placeNow, setState } from "./store";

/*
 * Lines that somebody pulled out of the rulers. They belong to a screen, are kept in the browser and
 * are in no file.
 */

export type GuideAxis = "x" | "y";
/** Where the lines are, in pixels from the top left corner of a frame. */
export type RulerGuides = Readonly<Record<GuideAxis, readonly number[]>>;
const NONE: RulerGuides = { x: [], y: [] };
/** Nobody pulls out more, and what is stored can be anything. */
const MOST = 200;

export const readGuides = (saved: Partial<Record<GuideAxis, unknown>>) => {
  const read = (list: unknown) =>
    Array.isArray(list)
      ? [
          ...new Set(
            list.filter(
              (at): at is number =>
                Number.isInteger(at) && Math.abs(at as number) < 100_000,
            ),
          ),
        ].slice(0, MOST)
      : [];
  return { x: read(saved.x), y: read(saved.y) };
};

let known: { place: string; guides: RulerGuides } | undefined;
/** The same object until one of them changes. */
export function guidesNow(state = getState()): RulerGuides {
  const place = placeNow(state);
  if (known?.place !== place) {
    const guides = readGuides(load<RulerGuides>(`guides:${place}`));
    known = {
      place,
      guides: guides.x.length || guides.y.length ? guides : NONE,
    };
  }
  return known.guides;
}
export function setGuides(guides: RulerGuides) {
  const place = placeNow(getState());
  known = { place, guides };
  save(`guides:${place}`, guides);
  // Everything that draws them listens to the state.
  setState({});
}
export const hasGuides = () => {
  const { x, y } = guidesNow();
  return x.length + y.length > 0;
};
export const clearGuides = () => setGuides(NONE);

/** The lines with one put somewhere, or taken away without a place. */
export function withGuide(
  guides: RulerGuides,
  axis: GuideAxis,
  from: number | undefined,
  to: number | undefined,
): RulerGuides {
  const list = [...guides[axis]];
  const index = from === undefined ? -1 : list.indexOf(from);
  if (index >= 0) list.splice(index, 1);
  if (to !== undefined && !list.includes(to)) list.push(to);
  return { ...guides, [axis]: list };
}
/** They come and go with the rulers. */
export const guidesShown = (state = getState()) =>
  state.rulers && state.mode === "design" && !state.bare;
