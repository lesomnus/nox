import { useSyncExternalStore } from "react";
import { captureSaved, captureScreen } from "../canvas/capture";
import { getState } from "../state/store";

export type Picture = Awaited<ReturnType<typeof captureScreen>>;

/** The canvas shows a version in far less, unless something is wrong with it or the computer is busy. */
const PATIENCE_MS = 5000;
let last: (Picture & { file: string }) | undefined;
const listeners = new Set<() => void>();

/**
 * Keeps how the screen looks before an agent changes it, because only the version on the canvas
 * can be drawn. This ends once a change cannot get into the picture any more, and the agent must
 * not hear of the request before that. Drawing it takes longer, and nobody waits for that.
 */
export async function keepPicture() {
  const { model, edit } = getState();
  const { file } = model;
  const revision = edit.savedRevision;
  // A draft is there already, or the screen has a problem and so no picture. The code is compared
  // without it.
  if (edit.pendingTask || edit.diagnostics.length) return;
  if (last?.file === file && last.revision === revision) return;
  await new Promise<void>((resolve) => {
    setTimeout(resolve, PATIENCE_MS);
    // The canvas can still be on its way there, such as after an edit a moment ago.
    captureScreen(undefined, undefined, { of: revision, copied: resolve })
      .then(
        (picture) => {
          if (picture.revision !== revision) return;
          last = { ...picture, file };
          for (const notify of listeners) notify();
        },
        () => {},
      )
      .finally(resolve);
  });
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
/** The picture of the saved version of a file, if there is one. */
export function usePictureBefore(file: string | undefined, revision: string) {
  const picture = useSyncExternalStore(subscribe, () => last);
  return picture && picture.file === file && picture.revision === revision
    ? picture
    : undefined;
}

/** Takes it when a draft is on the canvas already, because it was not ready before that. */
export async function pictureLater(file: string, revision: string) {
  const picture = await captureSaved(revision);
  if (picture.revision !== revision)
    throw new Error("The file was saved again meanwhile.");
  last = { ...picture, file };
  for (const notify of listeners) notify();
}
