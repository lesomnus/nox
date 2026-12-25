import { useEffect, useState } from "react";
import { ValueMenu } from "@lesomnus/nox";
import { getState, isBusy, notify } from "../state/store";

type Screens = { current: string; screens: string[] };
const labelOf = (path: string) =>
  path
    .split("/")
    .at(-1)!
    .replace(/\.tsx$/, "");

/** Switch to another screen the dev server offers. */
export function ScreenMenu() {
  const [list, setList] = useState<Screens>();
  useEffect(() => {
    let active = true;
    fetch("/__nox/screens")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((next?: Screens) => active && next?.screens && setList(next))
      // A server without this list still edits the screen it was started with.
      .catch(() => {});
    return () => void (active = false);
  }, []);
  if (!list) return null;
  return (
    <div className="screen-menu">
      <ValueMenu
        label="Screen"
        variant="compact"
        minMenuWidth={220}
        value={list.current}
        options={list.screens.map((path) => ({
          value: path,
          label: labelOf(path),
          description: path,
        }))}
        choose={async (name) => {
          if (isBusy(getState())) return;
          const response = await fetch("/__nox/screens", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
          });
          // The server reloads every open Studio page after the switch.
          if (!response.ok) notify(await response.text(), "error");
        }}
      />
    </div>
  );
}
