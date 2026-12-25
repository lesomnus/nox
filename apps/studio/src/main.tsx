import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";
import * as initial from "@screen";
import source from "@screen-source";
import { Studio } from "./app";
import "./panels/builtin";
import { showScreen, showSource, type ScreenModule } from "./state/store";
import "./studio.css";

showScreen(initial);
showSource(source);
createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <Studio />
  </ThemeProvider>,
);
if (import.meta.hot) {
  import.meta.hot.accept("@screen", (next) => {
    if (next) showScreen(next as unknown as ScreenModule);
  });
  import.meta.hot.accept("@screen-source", (next) => {
    if (next) showSource(String(next.default));
  });
}
