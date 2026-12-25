// The smallest page that uses the client library. `tests/server-sync.spec.ts` drives it.
import { useRef } from "react";
import { createRoot } from "react-dom/client";
import * as initial from "@screen";
import { connectStudio, keepFresh } from "./browser";
import * as dependent from "./harness-dependent";
import {
  ScreenBoundary,
  useEditState,
  useOverlay,
  type ScreenModule,
} from "./react";

const { client, edit } = await connectStudio({ label: "Harness" });
declare global {
  interface Window {
    nox: { client: typeof client; edit: typeof edit; shown: string[] };
  }
}
window.nox = { client, edit, shown: [] };

function Harness({ screen, gap }: { screen: ScreenModule; gap: string }) {
  const root = useRef<HTMLDivElement>(null);
  const { diagnostics, conflict, error } = useEditState(edit);
  useOverlay(edit, root, screen);
  return (
    <>
      <div className="art" ref={root}>
        <ScreenBoundary
          edit={edit}
          screen={screen}
          onShow={({ __nox }) => void window.nox.shown.push(__nox.revision)}
        />
      </div>
      <output id="dependent">{gap}</output>
      <pre id="diagnostics">
        {diagnostics.map((d) => `${d.stage}: ${d.message}`).join("\n")}
      </pre>
      <p id="problem">{(conflict ?? error)?.message}</p>
    </>
  );
}

const root = createRoot(document.getElementById("root")!);
let screen: ScreenModule = initial;
let { firstGap } = dependent;
const render = () =>
  root.render(<Harness screen={screen} gap={String(firstGap())} />);
render();

if (import.meta.hot) {
  import.meta.hot.accept("@screen", (next) => {
    if (next) screen = next as unknown as ScreenModule;
    else edit.renderFailed(edit.getState().revision, "The module threw.");
    render();
  });
  import.meta.hot.accept("./harness-dependent", (next) => {
    if (next) ({ firstGap } = next as unknown as typeof dependent);
    render();
  });
  keepFresh(() => screen.__nox.revision);
}
