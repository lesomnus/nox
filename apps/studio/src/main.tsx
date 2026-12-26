import { loaded } from "./client/light-react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";
import { startAssistant } from "./agent/state";
import { Studio } from "./app";
import { answerCaptures } from "./canvas/capture";
import { connectStudio } from "./client";
import { fetchVersion } from "./client/version";
import { watchHistory } from "./history/lost";
import "./panels/builtin";
import { followApp } from "./state/follow-app";
import { loadApp } from "./state/app";
import { loadPreviewStates } from "./state/preview-states";
import { connect, showScreen } from "./state/store";
import { sendUnsent, watchUnsent } from "./state/unsent";
import "./studio.css";

// The screen itself runs in frames of another origin. This page only knows its layers and text.
loaded();
const root = createRoot(document.getElementById("root")!);
try {
  await loadApp();
  const { client, edit } = await connectStudio();
  connect(edit);
  showScreen((await fetchVersion()) ?? edit.getState());
  await loadPreviewStates();
  root.render(
    <ThemeProvider>
      <Studio />
    </ThemeProvider>,
  );
  answerCaptures(client);
  watchHistory(client);
  followApp();
  watchUnsent();
  void sendUnsent();
  void startAssistant();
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
