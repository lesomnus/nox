import { componentIn, fileNameFor } from "../palette/templates";
import { runOf } from "./arrange";
import { scopeOf } from "./shared";
import type { NodeCommand } from "../client/protocol";
import {
  getSession,
  getState,
  isReviewing,
  layerById,
  run,
  runCode,
  settleEdits,
} from "./store";

/** Where a component goes that is made of layers. */
export type Home = "file" | "here";

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
/** The name of a component that somebody gave these words, or what is wrong with them. */
export function componentFor(words: string): {
  name?: string;
  problem?: string;
} {
  if (!words.trim()) return {};
  const file = fileNameFor(words).replace(/^[\W_]+/, "");
  if (!/[A-Za-z]/.test(file))
    return { problem: "Use at least one letter from A to Z." };
  if (/^[0-9]/.test(file)) return { problem: "Start with a letter." };
  return { name: componentIn(file) };
}
/** The file for a component next to the open one, which is called the way that one is. */
export function fileFor(name: string, file: string) {
  const own = file.slice(folderOf(file).length);
  const words = name.replace(/([a-z0-9])(?=[A-Z])/g, "$1-");
  return `${/^[A-Z]/.test(own) ? name : fileNameFor(words).toLowerCase()}.tsx`;
}

/** Makes the selected layers a component. Resolves with what is wrong, or nothing if it worked. */
export async function createComponent(
  name: string,
  home: Home,
): Promise<string | undefined> {
  await settleEdits();
  const state = getState();
  const { revision: at, layers, file } = state.model;
  const [id, to] = runOf(layers, state.selection) ?? [];
  if (id === undefined) return "Select elements that are next to each other.";
  const scope = scopeOf(layerById(state, id));
  const command: NodeCommand = {
    type: "extract",
    id,
    name,
    ...(to !== id && { to }),
    ...(scope && { scope }),
  };
  const mark = getSession().refusalMark;
  const summary = `Create component ${name}`;
  const own = fileFor(name, file);
  let done: boolean;
  if (home === "here")
    done = await run(command, { at, follow: "new", summary });
  else {
    // A draft is about files that are there.
    if (isReviewing(state))
      return "Save or discard the draft first, or put the component in this file.";
    const path = folderOf(file) + own;
    try {
      const { client, document } = getSession();
      const { source } = await client.call("document.extract", {
        document,
        revision: at,
        ...{ id, to, name, scope },
      });
      const module = `./${own.replace(/\.tsx$/, "")}`;
      done = await runCode([{ ...command, module }], summary, at, {
        follow: "new",
        create: { path, source },
      });
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }
  if (done) return;
  const refused = getSession().takeRefusals(mark).at(-1);
  const error = refused?.outside ? undefined : refused?.problem;
  if (error?.code === "already_exists")
    return `${own} exists already and is another one. Choose another name.`;
  return error?.message ?? "The screen was changed meanwhile. Try again.";
}
