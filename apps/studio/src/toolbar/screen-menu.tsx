import { useCallback, useEffect, useRef, useState } from "react";
import { ValueMenu } from "@lesomnus/nox";
import {
  goToScreen,
  leaveComponent,
  recentFiles,
  useGone,
} from "../state/screens";
import { nameOf, setState, useStudio } from "../state/store";

type Screens = { current: string; screens: string[] };
const labelOf = (path: string) => nameOf(path).replace(/\.tsx$/, "");
const other = "\0open";
const create = "\0new";

/** Switch to another screen the dev server offers, or open any other file. */
export function ScreenMenu() {
  const [list, setList] = useState<Screens>();
  const file = useStudio((s) => s.trail[0]?.file ?? s.model.file);
  const inside = useStudio((s) => !!s.component);
  const gone = useGone();
  const latest = useRef(0);
  // Files come and go outside of Studio. Nothing tells about those that nobody opened yet.
  const refresh = useCallback(() => {
    const turn = ++latest.current;
    fetch("/__nox/screens")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((next?: Screens) => {
        if (turn === latest.current && next?.screens) setList(next);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      latest.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  if (!list) return null;
  const paths = [
    ...new Set([
      ...list.screens,
      file,
      ...recentFiles().filter((path) => !gone.includes(path)),
    ]),
  ];
  const twice = (path: string) =>
    paths.filter((p) => labelOf(p) === labelOf(path)).length > 1;
  return (
    <div
      className="screen-menu"
      onPointerEnter={refresh}
      onPointerDown={refresh}
      onFocus={refresh}
    >
      <ValueMenu
        label="Screen"
        variant="compact"
        minMenuWidth={200}
        value={file}
        options={[
          ...paths.map((path) => ({
            value: path,
            label: labelOf(path),
            searchText: path,
            trailing: twice(path) ? (
              <small>{path.split("/").slice(-2, -1)}</small>
            ) : undefined,
          })),
          { value: create, label: "New screen…" },
          { value: other, label: "Open file…" },
        ]}
        choose={async (path) => {
          if (path === create) return setState({ dialog: "new" });
          if (path === other) return setState({ dialog: "open" });
          if (path === file) return inside ? leaveComponent(0) : undefined;
          await goToScreen(path);
        }}
      />
    </div>
  );
}
