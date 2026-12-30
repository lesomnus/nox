import type { StudioClient } from "../client";
import type { CaptureRequested, Layout } from "../client/protocol";
import {
  isExpanded,
  openable,
  type Captured,
  type LayoutProblems,
} from "../frame/protocol";
import { getState, nameOf, subscribe } from "../state/store";
import { pathTo } from "../state/tree";
import { dom } from "./dom";
import { isActive } from "../client/state";
import type { FrameLink } from "./link";
import { closeSpare, restSpare, spareAt, spareFailure } from "./spare";

const PATIENCE_MS = 10_000;
/** As base64, which the edit server accepts up to 4 MiB of. */
const SIZE_MAX = 4 * 1024 * 1024;
/** The edit server takes no more of them. */
const NAMES_MAX = 50;

/** Waits until something is true of the canvas, which changes with every measurement. */
export function until(true_: () => boolean, problem: string) {
  return new Promise<void>((resolve, reject) => {
    const look = () => {
      try {
        if (!true_()) return;
        resolve();
      } catch (e) {
        reject(e);
      }
      end();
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

const LATE =
  "The browser does not show the current version. The screen may have a problem, which studio_preview tells.";
const names = (given: unknown) =>
  Array.isArray(given) ? given.map(String).slice(0, NAMES_MAX) : [];
const problemsOf = ({ past, bottom, broken, over }: LayoutProblems) => ({
  past: names(past),
  bottom: names(bottom),
  broken: names(broken),
  over: names(over),
});

/** Pictures at other widths come one after another, because they share a frame. */
let line: Promise<unknown> = Promise.resolve();

type Options = {
  /** The version that it has to be, or else the one that the canvas goes to. */
  of?: string;
  /** See `FrameLink.capture`. */
  copied?: () => void;
  /** Tells which of these have no CSS. */
  classes?: string[];
  /** A layer that is or is in something closed, to open for the picture. */
  show?: string;
  /** Throws once nobody wants the picture any more. */
  wanted?: () => void;
  /** The frame shows this version for good, and not the one that the canvas has. */
  saved?: string;
};
/** What has to be open to see a layer. */
const closedAround = (id: string) =>
  pathTo(getState().model.layers, id)
    .filter((l) => openable.includes(l.name) && !isExpanded(l))
    .map((l) => l.id);
/** The screen as a frame draws it. Nothing the screen says is trusted, so it is checked. */
export async function captureScreen(
  width?: number,
  node?: string,
  options: Options = {},
) {
  const { show, of } = options;
  // Node IDs belong to the version that the agent has read.
  if (show || node)
    await until(() => {
      const { model, edit } = getState();
      return model.revision === (of ?? edit.revision);
    }, LATE);
  const wanted = [show, node].filter((id) => id !== undefined);
  const open = [...new Set(wanted.flatMap(closedAround))];
  if (show && !closedAround(show).length)
    throw new Error(
      `${show} is not something that opens, and not in it either. These can be shown open: ${openable.join(", ")}.`,
    );
  const { frameWidth } = getState();
  const frame = Math.round(width ?? frameWidth);
  // The person does not have to see how something opens and closes again.
  if (frame === Math.round(frameWidth) && !open.length)
    return take(() => dom.link, frame, node, options);
  return withSpare(() => {
    options.wanted?.();
    return take(() => spareAt(frame), frame, node, options, open);
  });
}
/** The screen as the saved file has it, while the canvas shows a draft. */
export const captureSaved = (saved: string) =>
  withSpare(async () => {
    // The one that is there follows the file.
    closeSpare();
    try {
      const frame = Math.round(getState().frameWidth);
      return await take(() => spareAt(frame, saved), frame, undefined, {
        saved,
      });
    } finally {
      closeSpare();
    }
  });
/** Does something with the frame that nobody sees, once nobody else needs it. */
export function withSpare<T>(act: () => Promise<T>) {
  const done = line.then(async () => {
    try {
      return await act();
    } finally {
      restSpare();
    }
  });
  line = done.catch(() => {});
  return done;
}
async function take(
  linkNow: () => FrameLink | null,
  frame: number,
  node: string | undefined,
  { copied, classes, ...options }: Options,
  open: string[] = [],
) {
  const asked = { width: frame, node, classes, open };
  const { picture, problem, revision } = await ask(
    linkNow,
    asked,
    options,
    copied,
  );
  if (!picture) throw new Error(problem || "The screen could not be drawn.");
  if (!isPicture(picture)) throw new Error("The screen sent no picture.");
  const { data, width, height, cut } = picture;
  const used = linkNow()?.wasUsed;
  return {
    ...{ data, width, height, cut: !!cut, frame, revision },
    ...problemsOf(picture),
    unstyled: names(picture.unstyled),
    ...(used && { used }),
  };
}
/** What the frame on the canvas finds wrong with its layout, as wide as the person has it. */
async function layoutNow(wanted: () => void): Promise<Layout> {
  const frame = Math.round(getState().frameWidth);
  const asked = { width: frame, layout: true };
  const answer = await ask(() => dom.link, asked, { wanted });
  const { layout, problem, revision } = answer;
  if (!layout) throw new Error(problem || "The screen did not answer.");
  return { ...problemsOf(layout), frame, revision };
}
/** Asks a frame once it shows the version. */
async function ask(
  linkNow: () => FrameLink | null,
  asked: Parameters<FrameLink["capture"]>[0],
  { of, wanted, saved }: Options,
  copied?: () => void,
) {
  const { width: frame } = asked;
  // A page that has to load again for a change starts over, and so does the picture.
  for (let left = 3; left; left--) {
    await until(() => {
      wanted?.();
      const { model, edit } = getState();
      const link = linkNow();
      const { snapshot } = link?.mirror ?? {};
      const revision = saved ?? model.revision;
      const wrong =
        link && link === dom.spare ? spareFailure(revision) : undefined;
      if (wrong)
        throw new Error(
          `The screen has a problem at ${frame} pixels: ${wrong}`,
        );
      return !!(
        (saved || model.revision === (of ?? edit.revision)) &&
        link?.drawn &&
        snapshot?.revision === revision &&
        snapshot.rendered
      );
    }, LATE);
    const message = await linkNow()!.capture(asked, copied);
    if (message) return message;
  }
  throw new Error("The screen loads again and again.");
}
const isPicture = ({ data, width, height }: Captured) =>
  typeof data === "string" &&
  data.startsWith("iVBORw0KGgo") &&
  data.length <= SIZE_MAX &&
  [width, height].every((n) => Number.isInteger(n) && n > 0 && n < 10_000);

/** What the dev server says about the draft of a task on a screen. See `WorkingFiles.draftOn`. */
type DraftNow = {
  /** Files of the screen that browsers have in another version. */
  outdated: string[];
  /** What the draft has that can be a class. */
  classes: string[];
  /** Tailwind has read the draft, if the app has Tailwind. */
  scanned: boolean;
};
/** Asks for it once browsers were sent everything up to an event. */
async function draftOn(path: string, task: string, seq: number) {
  const query = new URLSearchParams({ path, task, seq: String(seq) });
  const response = await fetch(`/__nox/screen/draft?${query}`);
  if (!response.ok) throw new Error("The development server does not answer.");
  return (await response.json()) as DraftNow;
}

/** Takes the pictures that the agents of this page ask for. */
export function answerCaptures(client: StudioClient) {
  const answer = async (
    { capture, document, task, ...asked }: CaptureRequested,
    seq: number,
  ) => {
    const { file } = getState().model;
    const wanted = client.state?.documents[document]?.path;
    try {
      if (wanted !== file)
        throw new Error(
          `Studio shows ${nameOf(file)}, so there is no picture of ${nameOf(wanted ?? "the other file")}.`,
        );
      const wantedNow = () => {
        const now = client.state?.tasks.find((t) => t.id === task);
        if (!now || !isActive(now)) throw new Error("The agent was stopped.");
      };
      const { outdated, classes, scanned } = await draftOn(file, task, seq);
      if (asked.layout) {
        const layout = await layoutNow(wantedNow);
        await client.call("capture.resolve", { capture, layout });
        return;
      }
      const picture = await captureScreen(
        asked.width ?? undefined,
        asked.node ?? undefined,
        {
          classes,
          show: asked.show ?? undefined,
          wanted: wantedNow,
        },
      );
      // Tailwind will have the CSS once the file is saved, and until then the screen looks wrong.
      if (!scanned && picture.unstyled.length && !outdated.includes(file))
        outdated.push(file);
      await client.call("capture.resolve", {
        capture,
        picture: { ...picture, outdated: outdated.slice(0, NAMES_MAX) },
      });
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
      void answer(message.data, message.seq).catch(() => {});
  });
}
