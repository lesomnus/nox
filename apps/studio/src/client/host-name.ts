import { isThisComputer } from "./network";

const BASE = 36;
/** The letters behind `xn--`, by RFC 3492. Nothing if it is not one of those. */
function decodeLabel(label: string): string | undefined {
  const text = label.slice(4);
  const at = text.lastIndexOf("-");
  const output = [...text.slice(0, Math.max(at, 0))];
  let [n, i, bias] = [128, 0, 72];
  for (let next = at < 0 ? 0 : at + 1; next < text.length; ) {
    const before = i;
    for (let weight = 1, k = BASE; ; k += BASE) {
      const digit = parseInt(text[next++] ?? "", BASE);
      if (Number.isNaN(digit)) return undefined;
      // `a` to `z` are 0 to 25, and the digits follow.
      const value = digit < 10 ? digit + 26 : digit - 10;
      i += value * weight;
      if (i > 0x7fffffff) return undefined;
      const limit = Math.min(Math.max(k - bias, 1), 26);
      if (value < limit) break;
      weight *= BASE - limit;
    }
    const count = output.length + 1;
    let delta = Math.floor((i - before) / (before ? 2 : 700));
    delta += Math.floor(delta / count);
    let k = 0;
    for (; delta > 455; k += BASE) delta = Math.floor(delta / (BASE - 1));
    bias = k + Math.floor((BASE * delta) / (delta + 38));
    n += Math.floor(i / count);
    if (n > 0x10ffff) return undefined;
    output.splice(i % count, 0, String.fromCodePoint(n));
    i = (i % count) + 1;
  }
  const letters = output.join("");
  // Nobody writes a plain name like this, except to hide it.
  return /[^\0-\x7f]/.test(letters) ? letters : undefined;
}

/** A host for a person to read. */
export type HostName = {
  /** What is asked for, letter by letter. */
  raw: string;
  /** The letters that it stands for, if those are others. Some look like letters of another name. */
  letters?: string;
  /** What it is, if it is not the name of a website. */
  about?: string;
};
export function readHost(raw: string): HostName {
  const [, name, port] = /^(.*?)(?::(\d+))?$/.exec(raw)!;
  if (isThisComputer(name))
    return {
      raw,
      about: `a program on this computer${port ? `, at port ${port}` : ""}`,
    };
  if (/^\d+(\.\d+){3}$/.test(name))
    return {
      raw,
      about: /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
        name,
      )
        ? "an IP address in your own network"
        : "an IP address, which does not say whose it is",
    };
  const labels = name.split(".");
  if (!labels.some((l) => l.startsWith("xn--"))) return { raw };
  const read = labels.map((l) => (l.startsWith("xn--") ? decodeLabel(l) : l));
  const letters = read.includes(undefined) ? name : read.join(".");
  // Nothing that could change how the rest of the line reads.
  const plain = /^[\p{L}\p{M}\p{N}._-]+$/u.test(letters);
  const about = "a name with letters that can look like others";
  return plain && letters !== name
    ? { raw, letters: port ? `${letters}:${port}` : letters, about }
    : { raw, about };
}
