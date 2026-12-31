import { createInkSparkleRenderer } from "./ink-sparkle-renderer";

type Renderer = ReturnType<typeof createInkSparkleRenderer>;
type User = { lost: () => void; restored: () => void };

/** How long the context stays after the last ink. The next press is quick then. */
const linger = 5000;

let canvas: HTMLCanvasElement | undefined;
let renderer: Renderer | undefined;
let timer = 0;
const users = new Set<User>();

const onLost = (event: Event) => {
  event.preventDefault();
  renderer = undefined;
  users.forEach((user) => user.lost());
};
const onRestored = () => {
  try {
    renderer = createInkSparkleRenderer(canvas!);
  } catch {
    return;
  }
  users.forEach((user) => user.restored());
};

function drop() {
  if (!canvas) return;
  canvas.removeEventListener("webglcontextlost", onLost);
  canvas.removeEventListener("webglcontextrestored", onRestored);
  renderer?.dispose();
  canvas
    .getContext("webgl2")
    ?.getExtension("WEBGL_lose_context")
    ?.loseContext();
  canvas = renderer = undefined;
}

/**
 * One WebGL context draws every ink of the document. To open one and to compile
 * the shader takes longer than all frames of a press, and a browser allows only
 * about 16. It opens with the first ink and closes some seconds after the last.
 */
export function openSharedRenderer(user: User) {
  clearTimeout(timer);
  users.add(user);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.dataset.inkSparkleSource = "";
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    try {
      renderer = createInkSparkleRenderer(canvas);
    } catch (error) {
      users.delete(user);
      drop();
      throw error;
    }
  }
  return {
    /** Draw a frame and copy it. False without a context. */
    draw(
      target: HTMLCanvasElement,
      progress: number,
      seed: number,
      width: number,
      height: number,
      ratio: number,
      ...rest: Rest
    ) {
      const context = target.getContext("2d");
      if (!renderer || !canvas || !context) return false;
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
      return true;
    },
    release() {
      if (!users.delete(user) || users.size) return;
      clearTimeout(timer);
      timer = window.setTimeout(drop, linger);
    },
  };
}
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
