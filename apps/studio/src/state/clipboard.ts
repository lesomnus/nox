import type { Layer } from "../../../../tooling/catalog";
import { fits, fitsRoot, isPart, refusal, ROOT } from "./nesting";
import type { Place } from "./arrange";
import { circleAmong, namedIn, usedIn } from "./circle";
import { hasCode, rootsOf, textSnippet, tsxOf } from "./snippet";
import {
  comesBack,
  deniedOffline,
  areLoose,
  copyInto,
  getSession,
  getState,
  isRemovable,
  nameIn,
  notify,
  removeLayers,
  run,
} from "./store";
import { indexOf, outermost, parentOf } from "./tree";

/** What was copied last on this page. The system clipboard has the same as text. */
let clip:
  | {
      file: string;
      ids: string[];
      revision: string;
      text: string;
      /** The components in it. */
      used: string[];
      /** The container it was cut from, where it goes back to if nothing is selected. */
      from?: string;
    }
  | undefined;

const textOf = (ids: readonly string[]) => {
  const { source, model } = getState();
  return ids.map((id) => tsxOf(source, model.layers, id)).join("\n");
};
const counted = (n: number) => (n === 1 ? "1 layer" : `${n} layers`);

/** Remember the selection and return its TSX. */
export function copySelection() {
  const { model, selection } = getState();
  const ids = outermost(model.layers, selection);
  if (!ids.length) return;
  const text = textOf(ids);
  const used = ids.flatMap((id) => usedIn(model.layers, id));
  clip = { file: model.file, ids, revision: model.revision, text, used };
  return text;
}
export function cutSelection() {
  const ids = outermost(getState().model.layers, getState().selection);
  if (!ids.length || (!comesBack() && deniedOffline())) return;
  if (!areLoose(ids, isRemovable)) return;
  if (hasCode(textOf(ids)))
    return void notify(
      "This layer uses code of the screen. Drag it, or copy and paste it, to keep that.",
    );
  const text = copySelection();
  const { model } = getState();
  const parent = parentOf(model.layers, ids[0])?.id;
  if (clip) clip.from = parent;
  void removeLayers(ids);
  return text;
}

/** After the selection, or inside it when it is another container that can hold the elements. */
function placeFor(
  names: readonly string[],
  copied: readonly string[],
): Place | undefined {
  const { model, selection } = getState();
  const { layers } = model;
  if (names.every((name) => fitsRoot(layers, name))) return { parent: ROOT };
  const holds = (l: Layer | undefined): l is Layer =>
    !!l && names.every((name) => fits(layers, l, name));
  const ids = outermost(layers, selection);
  const last = layers[indexOf(layers, ids.at(-1) ?? "")] as Layer | undefined;
  if (!last) {
    const from =
      clip?.from && clip.file === model.file
        ? nameIn(clip.from, clip.revision, model.revision)
        : "";
    return [layers[indexOf(layers, from)], layers[0]]
      .filter(holds)
      .map((l) => ({ parent: l.id }))[0];
  }
  if (ids.length === 1 && !copied.includes(last.id) && holds(last))
    return { parent: last.id };
  for (let child = last; ; ) {
    const parent = parentOf(layers, child.id);
    if (!parent) return;
    if (holds(parent))
      return {
        parent: parent.id,
        index: child.index === undefined ? undefined : child.index + 1,
      };
    child = parent;
  }
}

/** Paste TSX from any Studio, or plain text as a Text. Without text, what was copied here. */
export function paste(given = clip?.text) {
  if (!given?.trim()) return;
  const { model } = getState();
  const { layers, revision, file } = model;
  const same = clip && clip.text === given.replace(/\r\n/g, "\n");
  const session = getSession();
  // The elements themselves, while they are still what was copied. That also keeps their code.
  const ids =
    same && clip!.file === file && session.connects(clip!.revision, revision)
      ? clip!.ids.flatMap(
          (id) => session.resolve(id, clip!.revision, revision) ?? [],
        )
      : [];
  const whole =
    !!ids.length &&
    ids.length === clip!.ids.length &&
    textOf(ids) === clip!.text;
  // A component of the app can only come from its own screen.
  const roots =
    rootsOf(given) ??
    (whole ? ids.map((id) => layers[indexOf(layers, id)].name) : undefined);
  const [, tag] = /^\s*<([A-Za-z]\w*)/.exec(given) ?? [];
  const circle = circleAmong(same ? clip!.used : namedIn(given));
  if (circle) return notify(circle);
  if (!roots && tag) {
    const { selection } = getState();
    const at = layers[Math.max(0, indexOf(layers, selection.at(-1) ?? ""))];
    // A cell of a table has a place of its own, which says more.
    const misplaced = at && isPart(tag) && refusal(layers, at, tag);
    return notify(misplaced || "Only Nox components can be pasted.");
  }
  const source = roots ? given : textSnippet(given);
  const names = roots ?? ["Text"];
  const place = placeFor(names, ids);
  if (!place) {
    const [root] = layers;
    return notify(
      (root &&
        names.map((n) => refusal(layers, root, n)).find((reason) => reason)) ??
        "Select a container to paste into, such as a Stack or Box.",
    );
  }
  if (whole) return copyInto(ids, place);
  if (hasCode(source))
    return notify(
      "This was copied from another screen and uses its code. Only fixed properties can be pasted.",
    );
  const added = run(
    { type: "paste", id: place.parent, index: place.index, source },
    { follow: "new", summary: `Paste ${counted(names.length)}` },
  );
  // Nobody sees what is on the clipboard, and it can come from anywhere.
  if (!roots)
    void added?.then(
      (ok) => ok && notify("Pasted the text of the clipboard as a Text."),
    );
  return added;
}

/** For menus. Shortcuts use the events of the browser, which need no permission. */
export async function writeClipboard(text: string | undefined) {
  if (!text) return;
  await navigator.clipboard?.writeText(text).catch(() => {});
}
export async function pasteFromMenu() {
  const text = await navigator.clipboard?.readText().catch(() => undefined);
  await paste(text || undefined);
}
export const copyAsTsx = async () => {
  await writeClipboard(copySelection());
  notify("Copied as TSX.");
};
