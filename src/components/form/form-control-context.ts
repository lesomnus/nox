import { createContext } from "react";

/** What a FormField tells the control that is alone in it and does not take native attributes. */
export type FormControl = {
  /** For the element that gets the focus, which the visible label refers to. */
  id: string;
  describedBy?: string;
  invalid?: boolean;
};
export const FormControlContext = createContext<FormControl | undefined>(
  undefined,
);
