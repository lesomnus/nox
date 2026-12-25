import { captureScreen } from "../canvas/capture";
import { getState } from "../state/store";

export type Picture = Awaited<ReturnType<typeof captureScreen>>;

/** The request does not wait longer than this for a picture, which is only a convenience. */
const PATIENCE_MS = 1500;
let last: (Picture & { file: string }) | undefined;

/**
 * Keeps how the screen looks before an agent changes it, because only the version on the canvas
 * can be drawn.
 */
export async function keepPicture() {
  const { model, edit } = getState();
  const { revision, file } = model;
  if (revision !== edit.savedRevision) return;
  if (last?.file === file && last.revision === revision) return;
  const taken = captureScreen().then(
    (picture) => {
      if (picture.revision === revision) last = { ...picture, file };
    },
    // A screen with a problem has no picture. The code is compared without it.
    () => {},
  );
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS));
  await Promise.race([taken, patience]);
}

/** The picture of the saved version of a file, if there is one. */
export const pictureBefore = (file: string, revision: string) =>
  last?.file === file && last.revision === revision ? last : undefined;
