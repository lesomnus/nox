import type { ServerResponse } from "node:http";
import type { StudioConfig } from "../package/index.mjs";

const OPENER = "cross-origin-opener-policy";
const EMBEDDER = "cross-origin-embedder-policy";
const VALUES = ["require-corp", "credentialless"] as const;
/**
 * How the pages are cut off from other sites. Browsers give `SharedArrayBuffer` only to such pages,
 * and only if every page around them is cut off as well.
 */
export type Isolation = (typeof VALUES)[number];

type Headers = Readonly<
  Record<string, string | number | readonly string[] | undefined>
>;
const valueOf = (headers: Headers, name: string) =>
  String(
    Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ??
      "",
  )
    .split(";")[0]
    .trim()
    .toLowerCase();

/** The two headers among those that the app has for its own server. The rest could break Studio. */
export function isolationHeaders(headers: Headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) =>
      [OPENER, EMBEDDER].includes(name.toLowerCase()),
    ),
  );
}

/** Those of the devices that the app's own server does not deny to its pages. */
export const devicesOf = (
  devices: StudioConfig["devices"],
  headers: Headers = {},
) => {
  const policy = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === "permissions-policy",
  )?.[1];
  const denied = [...`${policy ?? ""}`.matchAll(/([\w-]+)\s*=\s*\(\s*\)/g)];
  return devices?.filter((d) => !denied.some(([, name]) => name === d));
};
/** What the project says about it, or else what the app's own server does. */
export function isolationOf(
  said: StudioConfig["crossOriginIsolation"],
  headers: Headers = {},
): Isolation | undefined {
  if (said === false) return;
  if (said === true) return "require-corp";
  if (said !== undefined) {
    if (VALUES.includes(said)) return said;
    throw new Error(
      `crossOriginIsolation can be true, false, ${VALUES.join(" or ")}, and not “${String(said)}”.`,
    );
  }
  const embedder = valueOf(headers, EMBEDDER);
  return valueOf(headers, OPENER) === "same-origin"
    ? VALUES.find((value) => value === embedder)
    : undefined;
}

/** For every answer, because the script of a worker needs them as well. */
export function isolate(
  res: ServerResponse,
  isolation: Isolation | undefined,
  /** Whether Studio, which is on another origin, shows it in a frame. */
  inFrame: boolean,
) {
  if (!isolation) return;
  res.setHeader(OPENER, "same-origin");
  res.setHeader(EMBEDDER, isolation);
  if (inFrame) res.setHeader("cross-origin-resource-policy", "cross-origin");
}

/**
 * A cookie as the browser keeps it for a frame of another site, which the screen is in Studio.
 * Without this it drops the ones of a usual session. `Partitioned` leaves them to frames in Studio,
 * so nothing that another site shows here gets them.
 */
export const cookieInFrame = (cookie: string) =>
  [
    ...cookie
      .split(";")
      .map((part) => part.trim())
      .filter(
        (part) => !/^(samesite|domain)\s*=|^(secure|partitioned)$/i.test(part),
      ),
    "SameSite=None",
    "Secure",
    "Partitioned",
  ].join("; ");

/** Has the cookies stay that the server of the app sets through a proxy. */
export function keepCookies(res: ServerResponse) {
  const { setHeader } = res;
  res.setHeader = function (name, value) {
    const isCookie = name.toLowerCase() === "set-cookie";
    return setHeader.call(
      this,
      name,
      isCookie ? [value].flat().map((c) => cookieInFrame(String(c))) : value,
    );
  };
}
