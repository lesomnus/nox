import { SCREEN_HOST } from "../src/frame/protocol";
import type { FrameNetwork, NetworkMode } from "../src/client/network";

const MODES: readonly NetworkMode[] = ["open", "listed", "same-origin"];
/**
 * A name or an IPv4 address, with a port if it is not the usual one. `*.` stands for every name
 * below. Browsers ignore anything else, such as IPv6 addresses, and would block it without a word.
 */
const HOST = /^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*(:(\d{1,5}|\*))?$/;

/** Reads where the screens may go. A mistake in it stops the start, and does not open anything. */
export function frameNetwork(
  mode: string = "open",
  hosts: readonly string[] = [],
): FrameNetwork {
  const known = MODES.find((m) => m === mode);
  if (!known)
    throw new Error(
      `The network of the screens can be ${MODES.join(", ")}, and not “${mode}”.`,
    );
  const names = hosts.map((host) => host.trim().toLowerCase()).filter(Boolean);
  for (const name of names)
    if (!HOST.test(name))
      throw new Error(
        `“${name}” is not a host for the screens. Write it like api.example.com, *.example.com or localhost:8080.`,
      );
  return { mode: known, hosts: known === "listed" ? names : [] };
}

/** The same from the environment, which wins over what a project says. */
export const networkFrom = (
  mode?: string,
  hosts?: readonly string[],
  { NOX_STUDIO_FRAME_NETWORK, NOX_STUDIO_FRAME_HOSTS } = process.env,
) =>
  frameNetwork(
    NOX_STUDIO_FRAME_NETWORK || mode,
    NOX_STUDIO_FRAME_HOSTS ? NOX_STUDIO_FRAME_HOSTS.split(",") : hosts,
  );

/** What a policy needs to know about the server. */
export type Place = {
  /** The port in the address of Studio, such as `:6010`. */
  port: string;
  /** Where the page connects to for updates, if that is another place. */
  updates?: string;
};

/**
 * The policy of everything that the origin of the screen answers. A worker has the policy of its own
 * script, and a document that is made inside of the screen has that of the screen.
 */
export function screenPolicy(
  { mode, hosts }: FrameNetwork,
  { port, updates }: Place,
) {
  // Browsers ignore IPv6 addresses here, and complain about them.
  const studio = ["127.0.0.1", "localhost"].map((h) => `http://${h}${port}`);
  const ancestors = `frame-ancestors ${studio.join(" ")}`;
  if (mode === "open") return ancestors;
  const listed = hosts.flatMap((h) => [`http://${h}`, `https://${h}`]);
  const sockets = [
    `ws://${SCREEN_HOST}${port}`,
    ...(updates ? [updates] : []),
    ...hosts.flatMap((h) => [`ws://${h}`, `wss://${h}`]),
  ];
  const files = ["'self'", ...listed, "data:", "blob:"].join(" ");
  const inline = "'unsafe-inline'";
  return [
    `default-src ${files}`,
    // Vite and React write scripts into the page. What the code can do is up to the person who lets
    // it run, and the policy is about where it can send something.
    `script-src 'self' ${[inline, "'unsafe-eval'", ...listed].join(" ")} blob:`,
    `style-src ${files} ${inline}`,
    `img-src ${files}`,
    `font-src ${files}`,
    `media-src ${files}`,
    `connect-src ${files} ${sockets.join(" ")}`,
    `frame-src ${files}`,
    `worker-src ${["'self'", ...listed].join(" ")} blob:`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `form-action ${["'self'", ...listed].join(" ")}`,
    `base-uri 'self'`,
    ancestors,
  ].join("; ");
}

/**
 * The policy of the page of Studio. A frame that goes to another address leaves its own policy
 * behind, with whatever it puts into the address. Only the page around it can hold it.
 */
export function studioPolicy({ mode, hosts }: FrameNetwork, { port }: Place) {
  const own = "frame-ancestors 'self'";
  if (mode === "open") return own;
  const listed = hosts.flatMap((h) => [`http://${h}`, `https://${h}`]);
  return `${own}; frame-src ${["'self'", `http://${SCREEN_HOST}${port}`, ...listed].join(" ")}`;
}
