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
  useEffect(() => {
    let active = true;
    fetch("/__nox/screens")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((next?: Screens) => active && next?.screens && setList(next))
      .catch(() => {});
    return () => void (active = false);
  }, []);
  if (!list) return null;
  const paths = [...new Set([...list.screens, ...recentFiles()])];
  const twice = (path: string) =>
    paths.filter((p) => labelOf(p) === labelOf(path)).length > 1;
  return (
    <div className="screen-menu">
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
