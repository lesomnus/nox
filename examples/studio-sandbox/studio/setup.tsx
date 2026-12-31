import { useMemo } from "react";
import { defineSetup } from "@lesomnus/nox-studio";
import { ScreenRouter } from "@lesomnus/nox-studio/react-router";
import { backendAt } from "../src/backend";
import { BackendProvider } from "../src/backend/backend";
import type { Call } from "../src/backend/protocol";
import { Shell } from "../src/shell";
import "../src/app.css";

/**
 * The server, or what it would say in another situation: `/assets?data=empty`, `loading` or
 * `error`. A preview state of Studio can have such an address.
 */
function serverAt(address: string): Call {
  const call = backendAt(address);
  const data = new URL(address, location.origin).searchParams.get("data");
  return <T,>(method: string, input?: Record<string, string>): Promise<T> => {
    if (method === "session" || !data) return call<T>(method, input);
    if (data === "loading") return new Promise(() => {});
    if (data === "empty") return Promise.resolve([] as T);
    return Promise.reject(new Error("The server does not answer."));
  };
}

export default defineSetup({
  wrapper: ({ children, place }) => (
    <ScreenRouter place={place}>
      <BackendProvider call={useMemo(() => serverAt(place.path), [place.path])}>
        {children}
      </BackendProvider>
    </ScreenRouter>
  ),
  shell: ({ children }) => <Shell>{children}</Shell>,
  screens: {
    "src/pages/asset.tsx": { address: "/assets/a-1" },
  },
});
