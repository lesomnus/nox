/** Where the code of a screen may go: anywhere, to hosts of a list, or nowhere but to Studio. */
export type NetworkMode = "open" | "listed" | "same-origin";
export type FrameNetwork = {
  mode: NetworkMode;
  /** Names with an optional port. `*.` stands for every name below. */
  hosts: readonly string[];
};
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
const split = (host: string) => /^(.*?)(?::(\d+|\*))?$/.exec(host)!.slice(1);
