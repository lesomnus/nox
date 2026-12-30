import { useSyncExternalStore } from "react";
import type { ConfigProblem } from "../client/config-problem";
import { useApp } from "./app";

// What there is to know before one starts stands in one bar above the canvas. It opens only when
// the person wants that, and Issues has all of it as well.

type State = {
  open: boolean;
  /** What the person has read about the configuration. */
  read?: string;
};
let state: State = { open: false };
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const notify of listeners) notify();
}
const useNotices = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    () => state,
  );
export const useNoticesOpen = () => useNotices().open;
export const noticesOpen = () => state.open;
export const showNotices = (open = true) => {
  if (open !== state.open) set({ open });
};

/** What is wrong with the configuration, for as long as it is. */
export const useConfigProblem = () => useApp().configProblem;
/** The same, until the person has read it. */
export function useConfigNotice() {
  const { read } = useNotices();
  const problem = useConfigProblem();
  return problem && JSON.stringify(problem) !== read ? problem : undefined;
}
export const readConfigNotice = (problem: ConfigProblem) =>
  set({ read: JSON.stringify(problem) });
