import { getSession } from "./store";

/** What became of files that this window knows, for those that are not where they were. */
type Moved = { missing: string[]; renamed: Record<string, string> };
const NOTHING: Moved = { missing: [], renamed: {} };

/** Asks the dev server which of the files are gone, and where they went if it can tell. */
export async function whereAre(paths: readonly string[]): Promise<Moved> {
  if (!paths.length) return NOTHING;
  const query = new URLSearchParams(paths.map((path) => ["of", path]));
  const response = await fetch(`/__nox/screens?${query}`).catch(() => {});
  if (!response?.ok) return NOTHING;
  const { missing = [], renamed = {} }: Partial<Moved> = await response.json();
  return { missing, renamed };
}

/** Calls back whenever files may have come or gone. Nothing tells about those nobody opened. */
export function watchFiles(look: () => void) {
  let timer = 0;
  const soon = () => {
    clearTimeout(timer);
    timer = window.setTimeout(look, 200);
  };
  const stop = getSession().client.listen((message) => {
    if (
      (message.type === "status" && message.status === "ready") ||
      (message.type === "event" &&
        (message.event === "document.deleted" ||
          message.event === "document.changed"))
    )
      soon();
  });
  addEventListener("focus", soon);
  look();
  return () => {
    clearTimeout(timer);
    stop();
    removeEventListener("focus", soon);
  };
}
