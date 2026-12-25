import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";
import { startAssistant } from "./agent/state";
import { Studio } from "./app";
import { undraw } from "./canvas/preview";
import { connectStudio, followScreen, keepFresh } from "./client";
import { applySetup } from "./client/setup";
import { watchHistory } from "./history/lost";
import "./panels/builtin";
import { connect, getState, showScreen } from "./state/store";
import "./studio.css";

const root = createRoot(document.getElementById("root")!);
try {
  const { client, edit } = await connectStudio();
  applySetup((await import("@studio-setup")).default);
  // A screen that throws while it loads must not keep Studio from opening.
  const first = await import("@screen").catch(() => undefined);
  connect(edit);
  const follower = followScreen(edit, first, showScreen, undraw);
  root.render(
    <ThemeProvider>
      <Studio edit={edit} />
    </ThemeProvider>,
  );
  watchHistory(client);
  void startAssistant();
  import.meta.hot?.accept("@screen", (next) => follower.replace(next));
  if (first) void keepFresh(() => getState().model.revision);
} catch (e) {
  root.render(
    <ThemeProvider>
      <div className="studio-failed" role="alert">
        <h1>Studio cannot reach its edit server</h1>
        <p>{e instanceof Error ? e.message : String(e)}</p>
        <p>Look at the terminal that runs Studio, then reload this page.</p>
      </div>
    </ThemeProvider>,
  );
}
