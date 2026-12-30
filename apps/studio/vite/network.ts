import { SCREEN_HOST } from "../src/frame/protocol";
import {
  frameSources,
  HOST,
  type FrameNetwork,
  type NetworkMode,
} from "../src/client/network";

/** Where browsers send what the policy blocked, on the origin of the screen. */
export const REPORTS = "/__nox/screen/blocked";

const MODES: readonly NetworkMode[] = ["open", "listed", "same-origin"];
/** Reads where the screens may go. A mistake in it stops the start, and does not open anything. */
export function frameNetwork(
  mode: string,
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

/**
 * The same from the environment, which wins over what a project says. If neither names a mode, a
 * list of hosts is one to keep to, and without a list the screens stay with their own server.
 */
export function networkFrom(
  mode?: string,
  hosts?: readonly string[],
  { NOX_STUDIO_FRAME_NETWORK, NOX_STUDIO_FRAME_HOSTS } = process.env,
) {
  const names = NOX_STUDIO_FRAME_HOSTS
    ? NOX_STUDIO_FRAME_HOSTS.split(",")
    : hosts;
  return frameNetwork(
    NOX_STUDIO_FRAME_NETWORK ||
      (mode ?? (names?.length ? "listed" : "same-origin")),
    names,
  );
}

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
    // The page hears of its own requests. Only this tells about those of its workers.
    `report-uri ${REPORTS}`,
  ].join("; ");
}

/**
 * The policy of the page of Studio. A frame that goes to another address leaves its own policy
 * behind, with whatever it puts into the address. Only the page around it can hold it.
 */
export function studioPolicy(network: FrameNetwork, { port }: Place) {
  const own = "frame-ancestors 'self'";
  if (network.mode === "open") return own;
  return `${own}; ${frameSources(network, `http://${SCREEN_HOST}${port}`)}`;
}
