import { appInfo, setApp, useApp } from "./app";
import { load, save } from "./persist";

type Seen = { texts: string[] };
const seen = () => load<Seen>("hints").texts ?? [];

/** Something to know once about the app, until the person puts it away. */
export function useHint() {
  const { hint } = useApp();
  return hint && !seen().includes(hint) ? hint : undefined;
}
export function dismissHint(hint: string) {
  save("hints", { texts: [...seen(), hint] } satisfies Seen);
  setApp({ ...appInfo() });
}
