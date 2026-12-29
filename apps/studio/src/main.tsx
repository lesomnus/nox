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
import { StudioError } from "./client/protocol";
import { aboutUnopened, isAway } from "./client/unopened";
import { fetchVersion, forgetVersions } from "./client/version";
import "./panels/builtin";
import { followApp } from "./state/follow-app";
import { loadApp } from "./state/app";
import { loadPreviewStates } from "./state/preview-states";
import { watchAssistant } from "./state/network";
import {
  followComponents,
  recentFiles,
  reopenComponent,
} from "./state/screens";
import { connect, notify, showScreen } from "./state/store";
import { followSheets } from "./state/sheets";
import { sendUnsent, watchUnsent } from "./state/unsent";
import { chooseScreen } from "./toolbar/start-page";
import "./studio.css";

// The screen itself runs in frames of another origin. This page only knows its layers and text.
loaded();
boot?.step("modules");
const root = createRoot(document.getElementById("root")!);
try {
  await loadApp().catch(() => {
    throw new StudioError("unavailable", "The dev server does not answer.");
  });
  // The dev server may have sent the screen before that, which was read without the app's types.
  forgetModels();
  forgetVersions();
  boot?.step("app");
  const { client, edit, problem } = await connectStudio({
    recent: recentFiles(),
    choose: (client, problem) => chooseScreen(root, client, problem),
  });
  connect(edit);
  followSheets(edit);
  showScreen((await fetchVersion()) ?? edit.getState());
  boot?.step("version");
  await loadPreviewStates();
  await reopenComponent();
  if (problem) {
    const { title, text } = aboutUnopened(problem);
    if (problem.renamed) notify(`${title}. ${text}`);
    else notify(text, "error", title);
  }
  root.render(
    <ThemeProvider defaultPreference="system">
      <Studio />
    </ThemeProvider>,
  );
  boot?.started();
  boot?.step("rendered");
  answerCaptures(client);
  publishConditions();
  watchAssistant();
  followApp();
  followComponents();
  watchUnsent();
  void sendUnsent();
  void startAssistant();
} catch (e) {
  // Whatever is wrong with a file is told where another one can be opened. See `connectStudio`.
  const away = e instanceof StudioError && isAway(e.code);
  root.render(
    <ThemeProvider defaultPreference="system">
      <div className="studio-failed" role="alert">
        <h1>
          {away
            ? "Studio cannot reach its edit server"
            : "Studio could not start"}
        </h1>
        <p>{e instanceof Error ? e.message : String(e)}</p>
        <p>
          Look at the terminal that runs Studio.
          {away
            ? " This page loads again by itself once the edit server runs."
            : " This page tries again by itself."}
        </p>
      </div>
    </ThemeProvider>,
  );
  boot?.failed(true);
}
