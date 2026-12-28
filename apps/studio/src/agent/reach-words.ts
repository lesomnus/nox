import { reaches, type FrameNetwork } from "../client/network";
import type { Capability } from "../client";

/** What new code can do, in the words of somebody who does not read code. */
export function wordsFor(c: Capability) {
  const { kind, name, host, address, unclear, missing } = c;
  const by = name === "address" ? "" : ` with ${name}`;
  if (kind === "network") {
    if (host) return `Talks to ${host}${by}`;
    if (unclear === "address")
      return `Talks to an address worked out at run time${by}`;
    if (unclear)
      return `May reach the network through ${name}, in a way that Studio cannot follow`;
    return `Asks this app’s own server for ${address}${by}`;
  }
  switch (kind) {
    case "import":
      return missing
        ? `Loads ${name}, which is not in package.json`
        : `Loads ${name}`;
    case "node":
      return `Loads ${name}, which only works in Node and not in a browser`;
    case "storage":
      return name === "document.cookie"
        ? "Reads or writes cookies"
        : `Keeps or reads data in the browser with ${name}`;
    case "clipboard":
      return "Uses the clipboard";
    case "window":
      return `Reaches other windows with ${name}`;
    case "code":
      if (unclear === "unreadable")
        return "Has a syntax error, so Studio cannot tell what it does";
      if (name === "URL.createObjectURL" && !unclear)
        return "Makes a file in the browser";
      return unclear === "elsewhere"
        ? `Runs code that this list cannot read, with ${name}`
        : `Runs a text as code with ${name}`;
    case "html":
      return `Makes elements from a text with ${name}`;
  }
}

/** What a person agrees to with one tick. */
export function permissionFor({ kind, name, host, unclear }: Capability) {
  if (host) return `Let it talk to ${host}`;
  if (unclear === "address")
    return "Let it talk to an address worked out at run time";
  if (unclear === "elsewhere")
    return `Let it run code that this list cannot read (${name})`;
  if (kind === "code" || kind === "html")
    return unclear === "unreadable"
      ? "Let it run although nobody can tell what it does"
      : `Let it do whatever that text says (${name})`;
  return `Let it use ${name}, which may reach any address`;
}

/** What the policy of the screen makes of it, if it does not let everything through. */
export function limitOf(c: Capability, network: FrameNetwork) {
  if (network.mode === "open" || !c.grant) return undefined;
  if (c.host)
    return reaches(network, c.host)
      ? undefined
      : `The network policy of the screen blocks ${c.host}, with or without this.`;
  return network.mode === "listed" && network.hosts.length
    ? `The network policy lets it reach only ${network.hosts.join(", ")}.`
    : "The network policy lets it reach only this app’s own server.";
}

/** What holds, whatever the list says. The list is made from the code, and the policy is not. */
export function certaintyOf({ mode, hosts }: FrameNetwork) {
  const reading = "This list is a reading of the code, not a guarantee.";
  if (mode === "open")
    return `${reading} To block the network, set frameNetwork in nox-studio.config.ts.`;
  return mode === "listed" && hosts.length
    ? `${reading} The browser blocks every address but ${hosts.join(", ")} and this app’s own server.`
    : `${reading} The browser blocks every address but this app’s own server.`;
}
export const NETWORK_NAMES: Record<FrameNetwork["mode"], string> = {
  open: "Network: open to every address",
  listed: "Network: only listed hosts",
  "same-origin": "Network: only this app’s own server",
};

/** One line or tick for the same thing, however often it is in the files. */
export function oneEach<T>(items: readonly T[], keyOf: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    return !seen.has(key) && seen.add(key);
  });
}
