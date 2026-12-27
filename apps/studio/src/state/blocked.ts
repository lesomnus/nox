import { getState, setState, useStudio } from "./store";

/** What a screen tried to reach. */
export type Blocked = { to: string };

/** A screen that asks every second must not fill the panel, nor can one that wants to. */
const LIMIT = 20;

/**
 * Keeps what the network policy held back, once for each place. It comes from the frame, so it can
 * say anything and is only shown.
 */
export function addBlocked(url: unknown) {
  const to = placeOf(String(url));
  const { blocked } = getState();
  if (!to || blocked.length >= LIMIT || blocked.some((b) => b.to === to))
    return;
  setState({ blocked: [...blocked, { to }] });
}
function placeOf(url: string) {
  try {
    const { host, protocol } = new URL(url);
    return (host || protocol).slice(0, 200);
  } catch {
    // Such as `inline`.
    return url.slice(0, 200);
  }
}
export const dismissBlocked = (to: string) =>
  setState({ blocked: getState().blocked.filter((b) => b.to !== to) });
export const useBlocked = () => useStudio((s) => s.blocked);

/** The policy of this page holds a frame that goes to another address by itself. */
export function watchFrames() {
  const heard = (e: SecurityPolicyViolationEvent) => {
    if (e.effectiveDirective === "frame-src") addBlocked(e.blockedURI);
  };
  document.addEventListener("securitypolicyviolation", heard);
  return () => document.removeEventListener("securitypolicyviolation", heard);
}
