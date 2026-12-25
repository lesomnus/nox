// A named import would fail the dependency scan of Vite, which reads the file from the disk.
import * as screen from "@screen";

/** Stands for any module of an app that imports the screen. */
export const firstGap = () =>
  screen.__nox.layers[0]?.fields.find((f) => f.name === "gap")?.value;
