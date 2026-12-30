import * as React from "react";

/*
 * Studio and the screen run React's development build, which Fast Refresh needs. For its own
 * tools, that build records a stack trace for every element and an entry for every render, which
 * takes longer than all the rest while something is dragged. React itself leaves the traces out
 * after the first ten thousand, so this only says that they were made already.
 *
 * Import this before anything that imports `react-dom`, which looks for the tools as it loads.
 */
type Internals = { recentlyCreatedOwnerStacks?: number };
const internals = (React as unknown as Record<string, Internals | undefined>)
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
if (internals && "recentlyCreatedOwnerStacks" in internals)
  Object.defineProperty(internals, "recentlyCreatedOwnerStacks", {
    get: () => 1e9,
    // React starts to count again from time to time.
    set: () => {},
  });

const tools = console as unknown as Record<string, unknown>;
const { timeStamp, createTask } = tools;
Object.assign(tools, { timeStamp: undefined, createTask: undefined });
/** Gives the tools back to everybody else. Call it once React has loaded. */
export const loaded = () =>
  void Object.assign(tools, { timeStamp, createTask });
