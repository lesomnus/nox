import { test as base } from "@playwright/test";

/**
 * One hidden canvas draws the ink of all `canvas[data-ink-sparkle]`, which are
 * copies of it. For a test each of them answers for its last frame as if it had
 * a WebGL context of its own: the uniforms, the pixels and the loss of it.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      // The context is ready with the page, also while a test holds the clock.
      const work = (run: (deadline: object) => void) => {
        queueMicrotask(() =>
          run({ didTimeout: false, timeRemaining: () => 50 }),
        );
        return 0;
      };
      Object.defineProperty(window, "requestIdleCallback", {
        configurable: true,
        get: () => work,
        set: () => {},
      });
      const extension = WebGL2RenderingContext.prototype.getExtension as (
        name: string,
      ) => unknown;
      WebGL2RenderingContext.prototype.getExtension = function (
        this: WebGL2RenderingContext,
        name: string,
      ) {
        return name === "KHR_parallel_shader_compile"
          ? null
          : extension.call(this, name);
      } as never;
      type Frame = {
        width: number;
        height: number;
        pixels: Uint8Array;
        uniforms: Record<string, unknown>;
      };
      const frames = new WeakMap<HTMLCanvasElement, Frame>();
      const get = HTMLCanvasElement.prototype.getContext as (
        ...args: unknown[]
      ) => RenderingContext | null;
      let shared: WebGL2RenderingContext | undefined;
      const names = [
        "u_color",
        "u_sparkle_color",
        "u_composite_1",
        "u_center",
        "u_max_radius",
        "u_resolution_scale",
        "u_noise_phase",
        "u_device_pixel_ratio",
      ];
      const copy = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) {
        copy.apply(this, args as never);
        const gl = (args[0] as { sparkleGl?: WebGL2RenderingContext })
          .sparkleGl;
        if (!gl || !this.canvas.matches("[data-ink-sparkle]")) return;
        shared = gl;
        const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
        const { width, height } = this.canvas;
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        frames.set(this.canvas, {
          width,
          height,
          pixels,
          uniforms: Object.fromEntries(
            names.map((name) => {
              const at = gl.getUniformLocation(program, name);
              return [name, at && gl.getUniform(program, at)];
            }),
          ),
        });
      } as never;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        ...args: unknown[]
      ) {
        if (args[0] !== "webgl2" || !this.matches("[data-ink-sparkle]")) {
          const context = get.apply(this, args);
          if (args[0] === "webgl2" && context)
            (this as { sparkleGl?: unknown }).sparkleGl = context;
          return context;
        }
        const frame = () => frames.get(this)!;
        return new Proxy(shared!, {
          get(gl, key) {
            if (key === "getUniformLocation")
              return (_: unknown, name: string) => name;
            if (key === "getUniform")
              return (_: unknown, name: string) => frame().uniforms[name];
            if (key === "readPixels")
              return (
                x: number,
                y: number,
                w: number,
                h: number,
                _format: number,
                _type: number,
                out: Uint8Array,
              ) => {
                const { width, pixels } = frame();
                for (let row = 0; row < h; row++) {
                  const from = ((y + row) * width + x) * 4;
                  out.set(pixels.subarray(from, from + w * 4), row * w * 4);
                }
              };
            if (key === "drawingBufferWidth") return frame().width;
            if (key === "drawingBufferHeight") return frame().height;
            const value = Reflect.get(gl, key, gl);
            return typeof value === "function" ? value.bind(gl) : value;
          },
        });
      } as never;
    });
    await use(page);
  },
});
