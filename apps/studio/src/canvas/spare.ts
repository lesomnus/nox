import { addressFor, screenOrigin } from "../frame/protocol";
import { addBlocked } from "../state/blocked";
import { getState } from "../state/store";
import { allowedNow } from "./allowed";
import { dom } from "./dom";
import { FrameLink } from "./link";
import { VIEWPORT } from "./mirror";
import { draw } from "./preview";

/** Loading the screen takes a while, and pictures at several widths often follow each other. */
const KEEP_MS = 20_000;
let timer = 0;
let failure: { revision: string; message: string } | undefined;

export function closeSpare() {
  clearTimeout(timer);
  dom.spare?.close();
  dom.spare?.iframe.remove();
  dom.spare = null;
  failure = undefined;
}

/**
 * A frame that nobody sees, with the open screen at another width than on the canvas. Scripts of
 * the screen lay it out for that width, which a frame of the canvas can only do before everyone's
 * eyes. What the person did in the app is not in it. With `saved` a new one shows that version of the
 * file below the draft.
 */
export function spareAt(width: number, saved?: string) {
  // Nothing tells the scripts of a hidden page about a new width, so they start with it.
  if (dom.spare && document.hidden && dom.spare.iframe.offsetWidth !== width)
    closeSpare();
  let { spare } = dom;
  if (!spare) {
    const iframe = document.createElement("iframe");
    iframe.title = "Pictures for the assistant";
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-forms",
    );
    iframe.allow = allowedNow();
    iframe.inert = true;
    // A browser draws no frames of a page that is out of sight, and what waits for one never ends.
    iframe.style.cssText = `position:fixed;left:0;top:0;z-index:-1;height:${VIEWPORT}px;border:0;opacity:0;pointer-events:none`;
    iframe.src =
      screenOrigin(location) + addressFor(getState().model.file, saved);
    spare = dom.spare = new FrameLink(-1, iframe, {
      measured({ mirror }) {
        if (mirror?.snapshot.rendered) failure = undefined;
      },
      failed: (_, revision, message) => (failure = { revision, message }),
      moved() {},
      heard(_, message) {
        // The network policy can hold something back at one width only.
        if (message.type === "blocked")
          addBlocked(message.url, message.directive);
      },
      resized() {},
    });
    iframe.style.width = `${width}px`;
    document.body.append(iframe);
    draw();
  }
  spare.iframe.style.width = `${width}px`;
  clearTimeout(timer);
  return spare;
}
/** What went wrong in it with a version. */
export const spareFailure = (revision: string) =>
  failure && (!failure.revision || failure.revision === revision)
    ? failure.message
    : undefined;
/** Nobody needs it for now. */
export function restSpare() {
  clearTimeout(timer);
  timer = window.setTimeout(closeSpare, KEEP_MS);
}
