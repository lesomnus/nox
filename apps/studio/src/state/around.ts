import { useSyncExternalStore } from "react";
import type { Around, SetupAnswer } from "../client/around";
import { appInfo } from "./app";
import { load, save } from "./persist";
import { getSession, notify, setState } from "./store";

// What the entry of the app has around it and the open screen does not get, for as long as the
// project has no setup.

type State = { of?: string; around?: Around; seen: number };
let state: State = { seen: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const notify of listeners) notify();
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** Asks once a frame has run the screen, because its modules are known from then on. */
export function askAround(file: string) {
  const { setup, withoutNox } = appInfo();
  const of = `${file} ${setup} ${withoutNox}`;
  if (state.of === of) return;
  set({ of, around: undefined });
  void fetch(`/__nox/screen/around?path=${encodeURIComponent(file)}`)
    .then((answer) => (answer.ok ? answer.json() : null))
    .then(
      (around: Around | null) =>
        state.of === of && set({ around: around ?? undefined }),
    )
    // It is asked again with the next version.
    .catch(() => state.of === of && set({ of: undefined }));
}
export const useAround = () =>
  useSyncExternalStore(subscribe, () => state).around;

const listed = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : names[0];
/** What the entry does, for the person. */
export function sentenceFor({ file, styles, wrappers }: Around) {
  const does = [
    styles.length &&
      `loads ${listed(styles.map((s) => (s.startsWith(".") ? s.split("/").at(-1)! : s)))}`,
    wrappers.length && `wraps the app in ${listed(wrappers)}`,
  ].filter(Boolean);
  return `${file.split("/").at(-1)} ${does.join(" and ")}. Screens in Studio do not get ${styles.length + wrappers.length > 1 ? "those" : "that"}.`;
}

type Seen = { texts: string[] };
const told = () => load<Seen>("around").texts ?? [];
/** The same, until the person has answered it. Issues goes on to list it. */
export function useAroundNotice() {
  const { around } = useSyncExternalStore(subscribe, () => state);
  return around && !told().includes(sentenceFor(around)) ? around : undefined;
}
export function dismissAround(around: Around) {
  const texts = [...new Set([...told(), sentenceFor(around)])];
  save("around", { texts } satisfies Seen);
  set({ seen: state.seen + 1 });
}
export function openSetup() {
  if (state.around) dismissAround(state.around);
  setState({ dialog: "setup" });
}

/** The setup that Studio would write, or did write. */
export async function askSetup(create = false): Promise<SetupAnswer> {
  const response = await fetch(`/__nox/setup${create ? "?create" : ""}`, {
    method: "POST",
    headers: { "x-nox-session": getSession().client.credentials },
  });
  const answer = (await response.json()) as SetupAnswer & { error?: string };
  if (answer.error) throw new Error(answer.error);
  if (answer.done)
    notify(
      `Created ${answer.file}. ${answer.config.file} names it as the setup.`,
    );
  return answer;
}
