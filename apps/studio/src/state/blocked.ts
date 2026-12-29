import { hot } from "../client/hot";
import {
  BLOCKED_EVENT,
  canAllow,
  openNetwork,
  reaches,
  type BlockedReport,
} from "../client/network";
import { kindOf, type BlockedKind } from "../client/blocked-kinds";
import { appInfo } from "./app";
import { getState, setState, useStudio } from "./store";

/** What a screen tried to reach. `host` is there if letting that through would help. */
export type Blocked = {
  to: string;
  host?: string;
  /** What it wanted from there. */
  kinds: readonly BlockedKind[];
};

/** A screen that asks every second must not fill the panel, nor can one that wants to. */
const LIMIT = 20;
/** No list of hosts opens these. */
const NEVER = ["object-src", "base-uri", "manifest-src"];

/**
 * Keeps what the network policy held back, once for each place. It comes from the frame, so it can
 * say anything: only the name of the host is taken from it, and only a person lets that through.
 */
export function addBlocked(url: unknown, directive?: unknown) {
  const { to, host } = placeOf(String(url));
  const helps = !NEVER.includes(String(directive));
  const { network = openNetwork } = appInfo();
  // This page can have an older policy than the frame.
  if (host && helps && reaches(network, host)) return;
  const { blocked } = getState();
  const known = blocked.find((b) => b.to === to);
  const kind = kindOf(String(url), String(directive));
  const isNew = {
    host: !!host && helps && !known?.host,
    kind: !!kind && !known?.kinds.includes(kind),
  };
  if (!to || (known ? !isNew.host && !isNew.kind : blocked.length >= LIMIT))
    return;
  const entry: Blocked = {
    to,
    ...(isNew.host ? { host } : known?.host && { host: known.host }),
    kinds: [...(known?.kinds ?? []), ...(kind && isNew.kind ? [kind] : [])],
  };
  setState({
    blocked: known
      ? blocked.map((b) => (b === known ? entry : b))
      : [...blocked, entry],
  });
}
function placeOf(url: string): Omit<Blocked, "kinds"> {
  try {
    const { host, protocol } = new URL(url);
    const to = (host || protocol).slice(0, 200);
    const allowable =
      /^(https?|wss?):$/.test(protocol) && canAllow(host, location);
    return { to, ...(allowable && { host }) };
  } catch {
    // Such as `inline`.
    return { to: url.slice(0, 200) };
  }
}
export const dismissBlocked = (to: string) =>
  setState({ blocked: getState().blocked.filter((b) => b.to !== to) });
export const useBlocked = () => useStudio((s) => s.blocked);

/**
 * The policy of this page holds a frame that goes to another address by itself. The dev server gets
 * the reports about workers.
 */
export function watchFrames() {
  const heard = (e: SecurityPolicyViolationEvent) => {
    if (e.effectiveDirective === "frame-src")
      addBlocked(e.blockedURI, e.effectiveDirective);
  };
  document.addEventListener("securitypolicyviolation", heard);
  const reported = ({ url, directive }: BlockedReport) =>
    addBlocked(url, directive);
  hot?.on(BLOCKED_EVENT, reported);
  return () => {
    document.removeEventListener("securitypolicyviolation", heard);
    hot?.off(BLOCKED_EVENT, reported);
  };
}
