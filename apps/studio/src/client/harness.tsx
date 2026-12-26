// The smallest page that uses the client library. `tests/server-sync.spec.ts` drives it.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
// The modules of a built Nox do not bring their styles along.
import "@lesomnus/nox/styles.css";
import { connectStudio } from "./browser";
import { keepFresh } from "./fresh";
import { ScreenBoundary, useEditState, useOverlay } from "./react";
import { followScreen, type Follower, type RunningScreen } from "./screen";

const { client, edit } = await connectStudio({ label: "Harness" });
declare global {
  interface Window {
    nox: { client: typeof client; edit: typeof edit; shown: string[] };
  }
}
window.nox = { client, edit, shown: [] };

let screen: RunningScreen;
let update = () => {};
let leave = () => {};
const first = await import("@screen").catch(() => undefined);
const follower: Follower = followScreen(
  edit,
  first,
  (next) => {
    screen = next;
    update();
  },
  () => leave(),
);

export function Harness() {
  const [, render] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const { diagnostics, conflict, error } = useEditState(edit);
  const clear = useOverlay(edit, root, screen);
  useEffect(() => {
    update = () => render((n) => n + 1);
    leave = () => clear.current();
  }, [clear]);
  return (
    <>
      <div className="art" ref={root}>
        <ScreenBoundary
          edit={edit}
          root={root}
          screen={screen}
          onShow={({ model }) => void window.nox.shown.push(model.revision)}
        />
      </div>
      <pre id="diagnostics">
        {diagnostics.map((d) => `${d.stage}: ${d.message}`).join("\n")}
      </pre>
      <p id="problem">{(conflict ?? error)?.message}</p>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
if (import.meta.hot) {
  import.meta.hot.accept("@screen", (next) => follower.replace(next));
  void keepFresh(() => ({
    path: screen.model.file,
    revision: screen.model.revision,
  }));
}
