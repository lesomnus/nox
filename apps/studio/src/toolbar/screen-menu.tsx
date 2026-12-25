import { useEffect, useState } from "react";
import { ValueMenu } from "@lesomnus/nox";
import {
  nameOf,
  notify,
  openScreen,
  recentFiles,
  setState,
} from "../state/store";

type Screens = { current: string; screens: string[] };
const labelOf = (path: string) => nameOf(path).replace(/\.tsx$/, "");
const other = "\0open";

/** Switch to another screen the dev server offers, or open any other file. */
export function ScreenMenu() {
  const [list, setList] = useState<Screens>();
  const update = () =>
    void fetch("/__nox/screens")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((next?: Screens) => next?.screens && setList(next))
      .catch(() => {});
  useEffect(update, []);
  if (!list) return null;
  const paths = [...new Set([...list.screens, ...recentFiles()])];
  const twice = (path: string) =>
    paths.filter((p) => labelOf(p) === labelOf(path)).length > 1;
  return (
    // Files come and go while Studio is open.
    <div
      className="screen-menu"
      onPointerDownCapture={update}
      onFocusCapture={update}
    >
      <ValueMenu
        label="Screen"
        variant="compact"
        minMenuWidth={200}
        value={list.current}
        options={[
          ...paths.map((path) => ({
            value: path,
            label: labelOf(path),
            searchText: path,
            trailing: twice(path) ? (
              <small>{path.split("/").slice(-2, -1)}</small>
            ) : undefined,
          })),
          { value: other, label: "Open file…" },
        ]}
        choose={async (path) => {
          if (path === other) return setState({ dialog: "open" });
          if (path === list.current) return;
          await openScreen(path).catch((e: Error) =>
            notify(e.message, "error"),
          );
        }}
      />
    </div>
  );
}
