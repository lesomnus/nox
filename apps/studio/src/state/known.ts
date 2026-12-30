import type { Layer } from "../../../../tooling/catalog";
import { getState, nameIn, setState } from "./store";

let takeApp = async () => {};
/** Says how the page takes over what the dev server knows. This module does without a page. */
export const takeAppWith = (take: () => Promise<void>) => void (takeApp = take);

/** What takes less than this is not worth a word. */
const QUICK_MS = 300;

/**
 * Whether the types of the app could say that something goes into a layer, and Studio may not have
 * read them since the component changed. The source says it by itself if it is simple.
 */
export const isUnsure = (layer: Layer | undefined): layer is Layer =>
  !!layer && !!(layer.external || layer.local) && !layer.container;

/**
 * Does something with a layer once the types of the app are those of its files, or after some
 * seconds without them. `act` gets what the layer is called by then.
 */
export async function onceKnown<T>(
  layer: Layer,
  act: (id: string) => T,
): Promise<Awaited<T> | undefined> {
  const { file, revision } = getState().model;
  const settling = `Reading what ${layer.name} takes…`;
  const tell = setTimeout(() => setState({ settling }), QUICK_MS);
  const answer = await fetch("/__nox/app/settled")
    .then((r) => r.json() as Promise<{ waited: boolean }>)
    .catch(() => undefined);
  if (answer?.waited) await takeApp().catch(() => {});
  clearTimeout(tell);
  if (getState().settling === settling) setState({ settling: undefined });
  const { model } = getState();
  if (model.file !== file) return;
  return await act(nameIn(layer.id, revision, model.revision) ?? layer.id);
}
