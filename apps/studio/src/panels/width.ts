import { useSyncExternalStore } from "react";

let width: number | undefined;
/** Reading it from the page makes the browser finish the layout, so it is kept. */
const read = () => (width ??= document.documentElement.clientWidth);
const subscribe = (notify: () => void) => {
  const resized = () => {
    width = undefined;
    notify();
  };
  // It may have changed since the last one stopped listening.
  width = undefined;
  window.addEventListener("resize", resized);
  return () => window.removeEventListener("resize", resized);
};
export const useWindowWidth = () => useSyncExternalStore(subscribe, read);
