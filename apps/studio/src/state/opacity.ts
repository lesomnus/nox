import {
  consented,
  getSession,
  getState,
  isStill,
  layerById,
  layerNow,
  notify,
  setEach,
  withPending,
} from "./store";
import { nodeOf } from "../canvas/dom";
import { valid } from "../source/value";
import type { Layer } from "../../../../tooling/catalog";

/** Two digits within this time are one number, as in Figma. */
const BURST_MS = 800;

/** `5` is 50 %, `0` is 100 %, and two digits are what they say. */
export const opacityOf = (digits: string) =>
  digits.length > 1
    ? Number(digits) / 100
    : digits === "0"
      ? 1
      : Number(digits) / 10;

/** What a layer calls its opacity, or nothing if it has none. */
export const opacityField = (layer: Layer) =>
  ["opacity", "style/opacity"]
    .map((name) => layer.fields.find((f) => f.name === name))
    .find((f) => f !== undefined);

type Burst = {
  digit: string;
  at: number;
  /** Selecting something else ends it. */
  pick: number;
  /** The step in the history that the first digit made, if it made one. */
  step: Promise<string | undefined>;
};
let burst: Burst | undefined;

/** A number key sets the opacity of the selection. The second one completes the number. */
export function typeOpacity(digit: string, now: number) {
  const { selection, pick } = getState();
  if (!selection.length || isStill(getState())) return;
  const open =
    burst && now - burst.at < BURST_MS && burst.pick === pick
      ? burst
      : undefined;
  const digits = (open?.digit ?? "") + digit;
  const step = (open?.step ?? Promise.resolve(undefined)).then((first) =>
    apply(opacityOf(digits), first),
  );
  // Two are a whole number, and the next one begins another.
  burst = open ? undefined : { digit, at: now, pick, step };
  return step;
}

const latest = () => getSession().nextStep("undo")?.id;
async function apply(opacity: number, first?: string) {
  const layers = getState().selection.flatMap(
    (id) => layerById(getState(), id) ?? [],
  );
  const fields = layers.map((layer) => ({
    layer,
    field: opacityField(layerNow(withPending(layer))),
  }));
  const without = fields.filter(
    ({ field }) => !field || !valid(field, opacity),
  );
  const names = [
    ...new Set(without.map(({ layer }) => layer.project ?? layer.name)),
  ];
  const lack = names.length
    ? `${names.join(" and ")} ${names.length > 1 ? "have" : "has"} no opacity`
    : "";
  const code = fields.find(({ field }) => field?.locked && !field.unlock);
  const said = [
    lack,
    ...(code
      ? [
          `code decides the opacity of ${code.layer.name} in line ${code.field!.line ?? code.layer.line}`,
        ]
      : []),
  ].filter(Boolean);
  const able = fields.filter(
    ({ field }) =>
      field && valid(field, opacity) && !(field.locked && !field.unlock),
  );
  if (!able.length)
    return void (
      said.length && notify(`${said.join("; ").replace(/^code /, "Code ")}.`)
    );
  // An element that nothing makes transparent needs no word about it.
  const opaque = (layer: Layer, value: unknown) =>
    opacity === 1 &&
    value === undefined &&
    nodeOf(layer.id)?.look.paint?.opacity === "1";
  const before = latest();
  const extend = first !== undefined && first === before ? first : undefined;
  const name = new Map(able.map(({ layer, field }) => [layer.id, field!.name]));
  const ids = able
    .filter(({ layer, field }) => !opaque(layer, field!.value))
    .map(({ layer }) => layer.id);
  const tell = () =>
    notify(
      [`Opacity ${Math.round(opacity * 100)} %`, ...said].join("; ") + ".",
    );
  if (!ids.length) return void tell();
  const saved = await consented(ids, false, "Change the opacity", (now) =>
    setEach(
      now.map((id, i) => [id, { [name.get(ids[i])!]: opacity }]),
      undefined,
      extend,
    ),
  );
  if (!saved) return;
  tell();
  const step = latest();
  // Without a change there is no step of its own that the next digit could go on with.
  return step !== before || extend ? step : undefined;
}
