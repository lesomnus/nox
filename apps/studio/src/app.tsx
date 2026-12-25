import { useEffect } from "react";
import { Grid } from "@lesomnus/nox";
import { Canvas } from "./canvas/canvas";
import { Inspector } from "./inspector/inspector";
import { Layers } from "./layers/layers";
import { redo, undo } from "./state/store";
import { StatusBar } from "./toolbar/status-bar";
import { Toolbar } from "./toolbar/toolbar";

export function Studio() {
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "z" ||
        e.target instanceof HTMLInputElement
      )
        return;
      e.preventDefault();
      void (e.shiftKey ? redo() : undo());
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  return (
    <Grid
      className="studio"
      columns="224px minmax(0,1fr) 264px"
      height="100dvh"
      minWidth={720}
    >
      <Toolbar />
      <Layers />
      <Canvas />
      <Inspector />
      <StatusBar />
    </Grid>
  );
}
