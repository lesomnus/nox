import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Welcome from "./screens/welcome";
import { ThemeProvider } from "./theme";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider value="calm">
      <Welcome />
    </ThemeProvider>
  </StrictMode>,
);
