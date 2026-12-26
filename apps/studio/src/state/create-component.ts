import { fileNameFor } from "../palette/templates";
import { runOf } from "./arrange";
import { scopeOf } from "./shared";
import { StudioError } from "../client/protocol";
import { getSession, getState, layerById, run, settleEdits } from "./store";

/** Where a component goes that is made of layers. */
export type Home = "file" | "here";

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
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
  if (id === undefined) return "Select layers next to each other first.";
  const command = {
    type: "extract" as const,
    id,
    name,
    ...(to !== id && { to }),
  };
  const save = async (module?: string) => {
    const saved = await run(
      { ...command, ...(module && { module }) },
      { at, follow: "new", summary: `Create component ${name}` },
    );
    if (saved) return;
    const { error } = getSession().getState();
    getSession().dismiss();
    return error?.message ?? "The screen was changed meanwhile. Try again.";
  };
  if (home === "here") return save();
  const { client, document } = getSession();
  const own = fileFor(name, file);
  try {
    const scope = scopeOf(layerById(state, id));
    const { source } = await client.call("document.extract", {
      document,
      revision: at,
      ...{ id, to, name },
      ...(scope && { scope }),
    });
    // The screen never names a file that is not there.
    await client.call("document.create", {
      path: folderOf(file) + own,
      source,
    });
  } catch (e) {
    return e instanceof StudioError || e instanceof Error
      ? e.message
      : String(e);
  }
  return save(`./${own.replace(/\.tsx$/, "")}`);
}
