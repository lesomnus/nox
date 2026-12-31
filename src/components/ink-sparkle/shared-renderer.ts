import { effectsLevel, whenIdle } from "../../effects/effects-store";
import { createInkSparkleRenderer } from "./ink-sparkle-renderer";

type Renderer = ReturnType<
  ReturnType<typeof createInkSparkleRenderer>["finish"]
>;
type User = { ready: () => void; lost: (error?: unknown) => void };
type Rest =
  Parameters<Renderer["draw"]> extends [
    number,
    number,
    number,
    number,
    number,
    ...infer Tail,
  ]
    ? Tail
    : never;

/** A page that nobody looks at keeps its context this long. */
const linger = 60_000;

const firstFrame: Rest = [
  [0, 0],
  [1, 1, 1, 1],
];

let canvas: HTMLCanvasElement | undefined;
let renderer: Renderer | undefined;
let opening = false;
let failure: unknown;
let timer = 0;
const users = new Set<User>();

const onLost = (event: Event) => {
  event.preventDefault();
  renderer = undefined;
  users.forEach((user) => user.lost());
};

function fail(error: unknown) {
  opening = false;
  failure = error;
  drop();
  users.forEach((user) => user.lost(error));
}

function compile() {
  const source = canvas!;
  opening = true;
  try {
    const program = createInkSparkleRenderer(source);
    const finish = () => {
      if (canvas !== source) return program.dispose();
      if (!program.compiled()) return void requestAnimationFrame(finish);
      try {
        renderer = program.finish();
      } catch (error) {
        // A context that is lost comes back with an event.
        if (source.getContext("webgl2")?.isContextLost()) opening = false;
        else fail(error);
        return;
      }
      // The first frame builds the pipeline, 150ms on a small card. Nobody sees it.
      drawInk(document.createElement("canvas"), 0.2, 0, 1, 1, 1, ...firstFrame);
      settle();
    };
    const settle = () => {
      if (canvas !== source) return;
      if (!program.settled()) return void requestAnimationFrame(settle);
      opening = false;
      if (renderer) users.forEach((user) => user.ready());
    };
    finish();
  } catch (error) {
    fail(error);
  }
}

function drop() {
  if (!canvas) return;
  canvas.removeEventListener("webglcontextlost", onLost);
  canvas.removeEventListener("webglcontextrestored", compile);
  renderer?.dispose();
  canvas
    .getContext("webgl2")
    ?.getExtension("WEBGL_lose_context")
    ?.loseContext();
  canvas = renderer = undefined;
}

const onVisibility = () => {
  clearTimeout(timer);
  if (document.hidden)
    timer = window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onVisibility);
      opening = false;
      drop();
    }, linger);
};

/**
 * One WebGL context draws every ink of the document. The first context and the
 * shader take up to 400ms with a graphics card, most of it on the main thread,
 * so they are made when the page has nothing else to do, and never in a press.
 */
export function warmInk() {
  if (canvas || opening || failure !== undefined) return;
  opening = true;
  whenIdle(() => {
    if (!opening || canvas) return;
    // Without a graphics card, or as the app asked, there is no ink.
    if (effectsLevel() !== "full") {
      opening = false;
      return;
    }
    canvas = document.createElement("canvas");
    // As large as most buttons. A larger one makes it grow, which takes a moment.
    canvas.width = 640;
    canvas.height = 128;
    canvas.dataset.inkSparkleSource = "";
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", compile);
    document.addEventListener("visibilitychange", onVisibility);
    compile();
  });
}

export const inkIsReady = () => renderer !== undefined && !opening;

export function openSharedRenderer(user: User) {
  users.add(user);
  if (inkIsReady()) user.ready();
  else if (failure !== undefined) user.lost(failure);
  else warmInk();
  return () => {
    users.delete(user);
  };
}

/** Draw a frame and copy it. */
export function drawInk(
  target: HTMLCanvasElement,
  progress: number,
  seed: number,
  width: number,
  height: number,
  ratio: number,
  ...rest: Rest
) {
  const context = target.getContext("2d");
  if (!renderer || !canvas || !context) return;
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }
  // It only grows, because a new size is a new buffer.
  if (canvas.width < w) canvas.width = w;
  if (canvas.height < h) canvas.height = h;
  renderer.draw(progress, seed, width, height, ratio, ...rest);
  context.globalCompositeOperation = "copy";
  context.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
}
