import { createRoot } from "react-dom/client";
import "@lesomnus/nox/styles.css";
import * as initial from "@screen";
import { Studio } from "./app";
import { showScreen, type ScreenModule } from "./state/store";
import "./studio.css";

showScreen(initial);
createRoot(document.getElementById("root")!).render(<Studio />);
if (import.meta.hot)
  import.meta.hot.accept("@screen", (next) => {
    if (next) showScreen(next as unknown as ScreenModule);
  });
