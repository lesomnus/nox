import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "@lesomnus/nox/styles.css";
import "../../../examples/consumer/screens.css";
import { handwritten } from "./handwritten";
// Written by the test, from the palette.
import { presets } from "./presets.generated";

const search = new URLSearchParams(location.search);
const from: Record<string, ComponentType> =
  search.get("side") === "preset" ? presets : handwritten;
const Case = from[search.get("case")!];

createRoot(document.getElementById("root")!).render(
  <div data-frame="" style={{ width: Number(search.get("width")) }}>
    <Case />
  </div>,
);
