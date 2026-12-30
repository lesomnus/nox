import { http } from "./http";
import type { Call } from "./protocol";
import { sandbox } from "./sandbox";

/** The server of this start of the app. `?as=Mina` in the address is somebody else in the sandbox. */
export const backendAt = (address: string): Call =>
  import.meta.env.VITE_BACKEND === "http"
    ? http
    : sandbox(new URL(address, location.origin).searchParams.get("as") ?? "");
