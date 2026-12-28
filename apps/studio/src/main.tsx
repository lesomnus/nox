import { loaded } from "./client/light-react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";
import { publishConditions } from "./agent/conditions";
import { startAssistant } from "./agent/state";
import { Studio } from "./app";
import { answerCaptures } from "./canvas/capture";
import { connectStudio } from "./client";
import { boot } from "./client/boot";
import { forgetModels } from "./client/models";
import { fetchVersion, forgetVersions } from "./client/version";
import "./panels/builtin";
import { followApp } from "./state/follow-app";
import { loadApp } from "./state/app";
import { loadPreviewStates } from "./state/preview-states";
import { watchAssistant } from "./state/network";
import { followComponents, reopenComponent } from "./state/screens";
import { connect, showScreen } from "./state/store";
import { followSheets } from "./state/sheets";
import { sendUnsent, watchUnsent } from "./state/unsent";
import "./studio.css";

// The screen itself runs in frames of another origin. This page only knows its layers and text.
loaded();
const root = createRoot(document.getElementById("root")!);
try {
  await loadApp();
  // The dev server may have sent the screen before that, which was read without the app's types.
  forgetModels();
  forgetVersions();
  const { client, edit } = await connectStudio();
  connect(edit);
  followSheets(edit);
  showScreen((await fetchVersion()) ?? edit.getState());
  await loadPreviewStates();
  await reopenComponent();
  root.render(
    <ThemeProvider>
      <Studio />
    </ThemeProvider>,
  );
  boot?.started();
  answerCaptures(client);
  publishConditions();
  watchAssistant();
  followApp();
  followComponents();
  watchUnsent();
  void sendUnsent();
  void startAssistant();
} catch (e) {
  root.render(
    <ThemeProvider>
      <div className="studio-failed" role="alert">
        <h1>Studio cannot reach its edit server</h1>
        <p>{e instanceof Error ? e.message : String(e)}</p>
        <p>
          Look at the terminal that runs Studio. This page loads again by itself
          once the edit server runs.
        </p>
      </div>
    </ThemeProvider>,
  );
  boot?.failed(true);
}
