// Tells Studio what the network policy kept the screen from. Imported before anything that the
// screen brings, so that nothing it does while it loads goes unnoticed.
import type { Envelope, FromFrame } from "./protocol";

document.addEventListener("securitypolicyviolation", (e) => {
  if (e.disposition !== "enforce") return;
  const message: FromFrame = {
    type: "blocked",
    url: e.blockedURI.slice(0, 2000),
    directive: e.effectiveDirective.slice(0, 100),
  };
  parent.postMessage({ nox: message } satisfies Envelope<FromFrame>, "*");
});
