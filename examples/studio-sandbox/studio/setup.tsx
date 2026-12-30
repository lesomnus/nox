import { defineSetup } from "@lesomnus/nox-studio";
import { BrowserRouter } from "react-router-dom";
import { call } from "../src/backend";
import { BackendProvider } from "../src/backend/backend";
import "../src/app.css";

export default defineSetup({
  wrapper: ({ children }) => (
    <BrowserRouter>
      <BackendProvider call={call}>{children}</BackendProvider>
    </BrowserRouter>
  ),
});
