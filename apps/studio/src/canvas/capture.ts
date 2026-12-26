import type { StudioClient } from "../client";
import type { CaptureRequested } from "../client/protocol";
import type { Captured } from "../frame/protocol";
import { getState, nameOf, subscribe } from "../state/store";
import { dom } from "./dom";

const PATIENCE_MS = 10_000;
/** As base64, which the edit server accepts up to 4 MiB of. */
const SIZE_MAX = 4 * 1024 * 1024;

/** Waits until something is true of the canvas, which changes with every measurement. */
function until(true_: () => boolean, problem: string) {
  return new Promise<void>((resolve, reject) => {
    const look = () => {
      if (!true_()) return;
      end();
      resolve();
    };
    const end = () => {
      clearInterval(timer);
      clearTimeout(limit);
      stop();
    };
    const stop = subscribe(look);
    const timer = setInterval(look, 100);
    const limit = setTimeout(() => {
      end();
      reject(new Error(problem));
    }, PATIENCE_MS);
    look();
  });
}

/** The screen as the frame draws it. Nothing the screen says is trusted, so it is checked. */
export async function captureScreen(
  width?: number,
  node?: string,
  {
    of,
    copied,
  }: {
    /** The version that it has to be, or else the one that the canvas goes to. */
    of?: string;
    /** See `FrameLink.capture`. */
    copied?: () => void;
  } = {},
) {
  await until(() => {
    const { model, edit } = getState();
    const { mirror } = dom.link ?? {};
    return (
      model.revision === (of ?? edit.revision) &&
      mirror?.snapshot.revision === model.revision &&
      mirror.snapshot.rendered
    );
  }, "The browser does not show the current version. The screen may have a problem, which studio_preview tells.");
  const frame = Math.round(width ?? getState().frameWidth);
  const { picture, problem, revision } = await dom.link!.capture(
    frame,
    node,
    copied,
  );
  if (!picture) throw new Error(problem || "The screen could not be drawn.");
  if (!isPicture(picture)) throw new Error("The screen sent no picture.");
  const { data, width: wide, height, cut } = picture;
  return { data, width: wide, height, cut: !!cut, frame, revision };
}
const isPicture = ({ data, width, height }: Captured) =>
  typeof data === "string" &&
  data.startsWith("iVBORw0KGgo") &&
  data.length <= SIZE_MAX &&
  [width, height].every((n) => Number.isInteger(n) && n > 0 && n < 10_000);

/** Takes the pictures that the agents of this page ask for. */
export function answerCaptures(client: StudioClient) {
  const answer = async ({ capture, document, ...asked }: CaptureRequested) => {
    const { file } = getState().model;
    const wanted = client.state?.documents[document]?.path;
    try {
      if (wanted !== file)
        throw new Error(
          `Studio shows ${nameOf(file)}, so there is no picture of ${nameOf(wanted ?? "the other file")}.`,
        );
      const picture = await captureScreen(
        asked.width ?? undefined,
        asked.node ?? undefined,
      );
      await client.call("capture.resolve", { capture, picture });
    } catch (e) {
      const problem = e instanceof Error ? e.message : String(e);
      await client.call("capture.resolve", { capture, problem });
    }
  };
  return client.listen((message) => {
    if (
      message.type === "event" &&
      message.event === "capture.requested" &&
      message.data.session === client.session
    )
      // The agent stops to wait by itself.
      void answer(message.data).catch(() => {});
  });
}
