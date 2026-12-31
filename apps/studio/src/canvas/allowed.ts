import { appInfo } from "../state/app";

/**
 * What a screen may do although it has another origin than Studio. It is cut off from other sites
 * only if the app asks for that, see `vite/isolation.ts`. Without the second one a dialog that opens
 * by itself cannot take the focus in Preview, and newer browsers log an error for each. `holdFocus`
 * keeps the focus with Studio while designing. The browser still asks the person for a device.
 */
export const allowedNow = () =>
  [
    "cross-origin-isolated",
    "focus-without-user-activation",
    ...(appInfo().devices ?? []),
  ].join("; ");
