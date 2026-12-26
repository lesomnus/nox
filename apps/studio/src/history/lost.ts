import { useSyncExternalStore } from "react";
import type {
  ClientMessage,
  History,
  HistoryEntry,
  StudioClient,
} from "../client";

/** Entries the server dropped because a file was saved outside Studio, oldest first. */
let lost: readonly HistoryEntry[] = [];
const listeners = new Set<() => void>();
const LIMIT = 20;

/** The entries that went away and contain one of the files. */
export const dropped = (
  before: History,
  after: History,
  outside: ReadonlySet<string>,
) => {
  const kept = new Set(after.entries.map((e) => e.id));
  const gone = before.entries.filter((e) => !kept.has(e.id));
  // Entries of other files can go with them, but only if one of these did.
  return gone.some((e) => e.documents.some((d) => outside.has(d.document)))
    ? gone
    : [];
};

/** Remembers what can no longer be undone, so that it does not vanish without a word. */
export function watchHistory(client: StudioClient) {
  let history = client.state?.history;
  let epoch = client.state?.epoch;
  let outside = new Set<string>();
  return client.listen((message: ClientMessage) => {
    const { state } = client;
    if (message.type === "event") {
      if (message.event === "document.changed") {
        const { document, origin } = message.data;
        if (origin.kind === "external") outside.add(document.id);
        else outside.delete(document.id);
      }
      if (message.event === "document.deleted")
        outside.add(message.data.document);
      if (message.event === "history.changed" && history && outside.size) {
        const gone = dropped(history, message.data.history, outside);
        outside = new Set();
        if (gone.length) {
          lost = [...lost, ...gone].slice(-LIMIT);
          for (const notify of listeners) notify();
        }
      }
    }
    // A restarted server counts from the beginning.
    if (state && state.epoch !== epoch) lost = [];
    epoch = state?.epoch;
    history = state?.history;
  });
}
/** Every step that can no longer be undone or redone, oldest first. */
export const lostSteps = () => lost;
export const useLost = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    () => lost,
  );
