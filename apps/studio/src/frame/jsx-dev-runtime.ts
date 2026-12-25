// The JSX runtime of the screen module. It is React's, except that Studio can keep the dialogs and
// drawers of the screen open.
import * as react from "react/jsx-dev-runtime";
import { overlayOf } from "./opened";

export const { Fragment } = react;
export const jsxDEV: typeof react.jsxDEV = (type, props, ...rest) =>
  react.jsxDEV(overlayOf(type, props), props, ...rest);
