/** Where the code of a screen may go: anywhere, to hosts of a list, or nowhere but to Studio. */
export type NetworkMode = "open" | "listed" | "same-origin";
export type FrameNetwork = {
  mode: NetworkMode;
  /** Names with an optional port. `*.` stands for every name below. */
  hosts: readonly string[];
};
/** What to expect as long as nobody has said it. */
export const openNetwork: FrameNetwork = { mode: "open", hosts: [] };

/** Whether the policy lets a screen reach a host, which has its port unless that is the usual one. */
export function reaches({ mode, hosts }: FrameNetwork, host: string) {
  if (mode === "open") return true;
  const [name, port = ""] = split(host);
  return hosts.some((listed) => {
    const [pattern, wanted = ""] = split(listed);
    const same = pattern.startsWith("*.")
      ? name.endsWith(pattern.slice(1))
      : name === pattern;
    return same && (wanted === "*" || wanted === port);
  });
}
/**
 * A name or an IPv4 address, with a port if it is not the usual one. `*.` stands for every name
 * below. Browsers ignore anything else, such as IPv6 addresses, and would block it without a word.
 */
export const HOST = /^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*(:(\d{1,5}|\*))?$/;

/** Whether a name leads to this computer, whatever the port. */
export const isThisComputer = (host: string) =>
  /^((.*\.)?localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])(:\d+)?$/.test(host);
/**
 * Whether one host can be let through by a click. A name stands for itself, and Studio's own server
 * is for Studio.
 */
export const canAllow = (host: string, { port }: { port: string }) =>
  HOST.test(host) &&
  !host.includes("*") &&
  !(
    isThisComputer(host) &&
    (/:(\d+)$/.exec(host)?.[1] ?? "80") === (port || "80")
  );

/**
 * Hosts that a well-known one sends its visitors on to. Each is the documented way to use that
 * service, and a pair is here only if the first is of no use without the second.
 *
 * - Google Fonts: the style sheet names the files of the fonts, which are on another host.
 */
const COMPANIONS: Readonly<Record<string, readonly string[]>> = {
  "fonts.googleapis.com": ["fonts.gstatic.com"],
};
/** Hosts to offer besides those that were blocked, and which one needs them. */
export const companionsOf = (hosts: readonly string[]) =>
  new Map(
    hosts.flatMap((host) =>
      Object.hasOwn(COMPANIONS, host)
        ? COMPANIONS[host].map((other): [string, string] => [other, host])
        : [],
    ),
  );

/** What a browser reports about a request of a worker, which the page of the worker cannot see. */
export type BlockedReport = { url: string; directive: string };
export const BLOCKED_EVENT = "nox:blocked";

/** What a page asks for: one more host, or another mode. */
export type NetworkRequest = ({ allow: string[] } | { mode: NetworkMode }) & {
  /** Write a configuration for a project that has none. */
  create?: boolean;
};
export type NetworkAnswer =
  | { state: "changed"; file: string }
  /** A person has to write it. */
  | { state: "paste"; file: string; why: string; code: string }
  | { state: "missing"; file: string; code: string }
  /** Variables of the terminal win over the file. */
  | { state: "environment"; code: string };

/** The policy of the page around the screens. A frame that leaves has no policy of its own. */
export const frameSources = ({ hosts }: FrameNetwork, screen: string) =>
  [
    "frame-src 'self'",
    screen,
    ...hosts.flatMap((h) => [`http://${h}`, `https://${h}`]),
  ].join(" ");

const split = (host: string) => /^(.*?)(?::(\d+|\*))?$/.exec(host)!.slice(1);
