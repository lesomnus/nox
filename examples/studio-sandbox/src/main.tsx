import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@lesomnus/nox/styles.css";
import "./app.css";
import { App } from "./app";
import { call } from "./backend";
import { BackendProvider } from "./backend/backend";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <BackendProvider call={call}>
        <App />
      </BackendProvider>
    </BrowserRouter>
  </StrictMode>,
);
