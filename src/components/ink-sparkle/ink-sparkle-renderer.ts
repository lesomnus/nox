import flutterShader from "./ink-sparkle.frag?raw";
import {
  inkSparkleFrame,
  type InkSparkleCenterMotion,
} from "./ink-sparkle-model";

// Keep the vendored file unchanged. Adapt Flutter's bindings to WebGL2 and
// replace its final white sparkle tint with an optional color/strength uniform.
export const inkSparkleFragmentShader = flutterShader
  .replace("#version 320 es", "#version 300 es")
  .replace(
    "#include <flutter/runtime_effect.glsl>",
    `
uniform float u_device_pixel_ratio;
uniform float u_viewport_height;
uniform vec4 u_sparkle_color;
vec2 FlutterFragCoord() {
  return vec2(gl_FragCoord.x, u_viewport_height - gl_FragCoord.y) / u_device_pixel_ratio;
}`,
  )
  .replace(/layout\(location = \d+\) /g, "")
  .replace(/float (u_\w+) = (u_composite_1\.\w);/g, "#define $1 $2")
  .replace(
    "mix(wave_color, vec4(1.0), sparkle)",
    "mix(wave_color, vec4(u_sparkle_color.rgb, 1.0), sparkle * u_sparkle_color.a)",
  );

const vertexShader = `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

/**
 * Starts to compile and returns at once, because to wait for a graphics card
 * can hold up the page for 200ms. Call `finish` when `compiled` says so.
 */
export function createInkSparkleRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error("InkSparkle requires WebGL2.");
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  const dispose = () => {
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
    shaders.forEach((shader) => gl.deleteShader(shader));
  };
  try {
    function compile(type: number, source: string) {
      const shader = gl!.createShader(type);
      if (!shader) throw new Error("Unable to allocate InkSparkle shader.");
      shaders.push(shader);
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      return shader;
    }
    const vertex = compile(gl.VERTEX_SHADER, vertexShader);
    const fragment = compile(gl.FRAGMENT_SHADER, inkSparkleFragmentShader);
    program = gl.createProgram();
    if (!program) throw new Error("Unable to allocate InkSparkle program.");
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    const finish = () => {
      if (!gl.getProgramParameter(program!, gl.LINK_STATUS)) {
        const log =
          shaders.map((shader) => gl.getShaderInfoLog(shader)).join("") ||
          gl.getProgramInfoLog(program!);
        dispose();
        throw new Error(log || "InkSparkle shader compilation failed.");
      }
      buffer = gl.createBuffer();
      if (!buffer) throw new Error("Unable to allocate InkSparkle geometry.");
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW,
      );
      const position = gl.getAttribLocation(program!, "position");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const names = [
        "u_color",
        "u_sparkle_color",
        "u_composite_1",
        "u_center",
        "u_max_radius",
        "u_resolution_scale",
        "u_noise_scale",
        "u_noise_phase",
        "u_circle1",
        "u_circle2",
        "u_circle3",
        "u_rotation1",
        "u_rotation2",
        "u_rotation3",
        "u_device_pixel_ratio",
        "u_viewport_height",
      ];
      const uniform = Object.fromEntries(
        names.map((name) => [name, gl.getUniformLocation(program!, name)]),
      );
      return {
        draw(
          progress: number,
          seed: number,
          width: number,
          height: number,
          ratio: number,
          origin: readonly [number, number],
          color: readonly [number, number, number, number],
          centerMotion: InkSparkleCenterMotion = "to-center",
          sparkleColor: readonly [number, number, number, number] = [
            1, 1, 1, 1,
          ],
        ) {
          // The lower left corner of the canvas, which can be larger.
          const rasterWidth = Math.max(1, Math.round(width * ratio));
          const rasterHeight = Math.max(1, Math.round(height * ratio));
          const frame = inkSparkleFrame(
            progress,
            width,
            height,
            origin,
            seed,
            centerMotion,
          );
          gl.useProgram(program);
          gl.viewport(0, 0, rasterWidth, rasterHeight);
          gl.uniform4f(uniform.u_color, ...color);
          gl.uniform4f(uniform.u_sparkle_color, ...sparkleColor);
          gl.uniform4f(
            uniform.u_composite_1,
            frame.alpha,
            frame.sparkleAlpha,
            1,
            frame.radiusScale,
          );
          gl.uniform2f(uniform.u_center, ...frame.center);
          gl.uniform1f(uniform.u_max_radius, frame.maxRadius);
          gl.uniform2f(uniform.u_resolution_scale, ...frame.resolutionScale);
          gl.uniform2f(uniform.u_noise_scale, ...frame.noiseScale);
          gl.uniform1f(uniform.u_noise_phase, frame.noisePhase);
          gl.uniform2f(uniform.u_circle1, ...frame.circle1);
          gl.uniform2f(uniform.u_circle2, ...frame.circle2);
          gl.uniform2f(uniform.u_circle3, ...frame.circle3);
          gl.uniform2f(uniform.u_rotation1, ...frame.rotation1);
          gl.uniform2f(uniform.u_rotation2, ...frame.rotation2);
          gl.uniform2f(uniform.u_rotation3, ...frame.rotation3);
          gl.uniform1f(uniform.u_device_pixel_ratio, ratio);
          gl.uniform1f(uniform.u_viewport_height, rasterHeight);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        dispose,
      };
    };
    let fence: WebGLSync | null = null;
    return {
      /** True when the card has done all work until now. Asks, and does not wait. */
      settled: () => {
        if (!parallel || gl.isContextLost()) return true;
        if (!fence) {
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
        }
        return (
          !fence || gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED
        );
      },
      compiled: () =>
        !parallel ||
        gl.isContextLost() ||
        gl.getProgramParameter(program!, parallel.COMPLETION_STATUS_KHR) ===
          true,
      finish,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
