import { createContext } from "react";
import type { DrawerSide } from "./drawer";

export const DrawerSideContext = createContext<DrawerSide | undefined>(
  undefined,
);
