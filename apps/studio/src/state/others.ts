import { useMemo, useSyncExternalStore } from "react";
import { publishSelection, type Session } from "../client";
import { getSession, getState, nameIn, subscribe, useStudio } from "./store";

/** Another window or an AI agent that works on this workspace. */
export type Other = Session & {
  /** It is the one that may change this file now. */
  holds: boolean;
  /** The layer of the version on the canvas it has selected. */
  layer?: string;
  /** Where its selection is, for people. */
  place?: string;
};

const listen = (changed: () => void) => getSession().client.listen(changed);
const server = () => getSession().client.state;

/** Everyone else who is here, in the order they came. */
export function useOthers(): Other[] {
  const revision = useStudio((s) => s.model.revision);
  const sessions = useSyncExternalStore(listen, () => server()?.sessions);
  const selections = useSyncExternalStore(listen, () => server()?.selections);
  const leases = useSyncExternalStore(listen, () => server()?.leases);
  return useMemo(() => {
    const { document, client } = getSession();
    const owner = leases?.[document]?.owner;
    return Object.values(sessions ?? {})
      .filter((s) => s.id !== client.session && s.kind !== "tool")
      .filter((s) => s.connected || s.id === owner)
      .map((session) => {
        const selection = selections?.[session.id];
        const here = selection?.document === document && selection.node;
        const file = selection?.path.split("/").at(-1);
        return {
          ...session,
          holds: session.id === owner,
          layer:
            (here && nameIn(here, selection.revision, revision)) || undefined,
          place: selection?.name
            ? `${selection.label ?? selection.name} in ${file}`
            : file,
        };
      });
  }, [sessions, selections, leases, revision]);
}

/** This window as the others see it. */
export const useMyself = () =>
  useSyncExternalStore(
    listen,
    () => server()?.sessions[getSession().client.session],
  );

export const colorOf = ({ color }: Session) => `var(--studio-person-${color})`;

const PAUSE = 300;
const RETRIES = 5;
/** Tells the others, and the AI agents of this person, what is selected here. */
export function shareSelection() {
  let shared = "";
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const share = () => {
    timer = undefined;
    const { client, document } = getSession();
    const { selected, model, edit } = getState();
    // The server knows the nodes of its latest version only. Another call follows with that.
    if (edit.revision !== model.revision || client.status !== "ready") return;
    // An edit on its way makes another version, and the canvas follows with a call of its own.
    if (edit.busy) return;
    const { revision } = model;
    const next = [client.state?.epoch, client.session, revision, selected];
    if (next.join() === shared) return;
    shared = next.join();
    publishSelection(client, {
      document,
      revision,
      node: selected || undefined,
    }).then(
      () => (failures = 0),
      () => {
        // The version changed at the same moment. The canvas may have the new one already.
        if (++failures > RETRIES) return;
        shared = "";
        later();
      },
    );
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(share, PAUSE);
  };
  later();
  return subscribe(later);
}
