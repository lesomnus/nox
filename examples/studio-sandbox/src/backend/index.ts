import { http } from "./http";
import { sandbox } from "./sandbox";

/** The server of this start of the app. `?as=Mina` in the address is somebody else in the sandbox. */
export const call =
  import.meta.env.VITE_BACKEND === "http"
    ? http
    : sandbox(new URLSearchParams(location.search).get("as") ?? "");
