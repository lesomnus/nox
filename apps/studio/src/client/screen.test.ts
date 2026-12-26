import { expect, it } from "vitest";
import { addressOf } from "./screen";

it("calls a module what Vite calls it in an update, however it was loaded", () => {
  const at = "http://screen.localhost:6010/apps/a%20b.tsx";
  for (const query of [
    "?nox-screen",
    "?import&nox-screen&t=17",
    "?nox-screen&t=17",
    "?t=17&nox-screen",
  ])
    expect(addressOf(at + query)).toBe("/apps/a b.tsx?nox-screen");
  for (const query of ["", "?t=17", "?import&t=17"])
    expect(addressOf(at + query)).toBe("/apps/a b.tsx");
});
