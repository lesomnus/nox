/**
 * How much Nox may draw, for the whole document. Style sheets read it from
 * `data-nox-effects` on the root element, and components from `effectsLevel`.
 */
export type EffectsLevel = "full" | "reduced" | "off";
export type EffectsPreference = EffectsLevel | "auto";

const requests: { preference: EffectsPreference }[] = [];
const listeners = new Set<() => void>();
let slow: boolean | undefined;
let checking = false;

/** What the last provider asks for. Without one, or with "auto", the browser decides. */
export function effectsLevel(): EffectsLevel {
  const preference = requests.at(-1)?.preference ?? "auto";
  if (preference !== "auto") return preference;
  return slow ? "reduced" : "full";
}

let shown: EffectsLevel = "full";
function update() {
  const level = effectsLevel();
  if (level === shown) return;
  shown = level;
  const root = document.documentElement;
  if (level === "full") delete root.dataset.noxEffects;
  else root.dataset.noxEffects = level;
  listeners.forEach((listener) => listener());
}

export function subscribeEffects(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestEffects(preference: EffectsPreference) {
  const request = { preference };
  requests.push(request);
  update();
  return () => {
    requests.splice(requests.indexOf(request), 1);
    update();
  };
}

/**
 * True if the processor draws the page: a virtual machine, a remote desktop, a
 * test runner, a blocked driver. A browser says so when it is asked for a
 * context without a "major performance caveat", or by the name of the renderer.
 */
export function drawsInSoftware() {
  const options = { failIfMajorPerformanceCaveat: true };
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext(
    "webgl",
    options,
  ) as WebGLRenderingContext | null;
  if (!gl) return true;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const names = [
    gl.getParameter(gl.RENDERER),
    info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
  ].join(" ");
  // Not at once. While one context is there, the next takes 10ms and not 160ms.
  setTimeout(() => gl.getExtension("WEBGL_lose_context")?.loseContext(), 5000);
  return /swiftshader|llvmpipe|softpipe|swrast|software|basic render/i.test(
    names,
  );
}

/** After what the page has to do now, in the order of the calls. */
export function whenIdle(work: () => void) {
  if (typeof requestIdleCallback === "function")
    requestIdleCallback(work, { timeout: 1000 });
  else setTimeout(work, 50);
}

/** Ask the browser once for each document, after the first paint. */
export function detectEffects() {
  if (checking || typeof document === "undefined") return;
  checking = true;
  const check = () => {
    // An app that decided needs no answer, unless it changes its mind.
    if ((requests.at(-1)?.preference ?? "auto") !== "auto") {
      checking = false;
      return;
    }
    try {
      slow = drawsInSoftware();
    } catch {
      slow = false;
    }
    update();
  };
  whenIdle(check);
}
