import { createContext } from "react";

/**
 * True in a ResourceTable whose rows are list items. Its cells say so with an
 * attribute, because the rules that place them by number would otherwise be
 * tried for every element of every page.
 */
export const NarrowTableContext = createContext(false);
