import type { Layer, Model } from "../../../../tooling/catalog";
import { fitsRoot, isPart, refusal, ROOT } from "./nesting";
import type { Place } from "./arrange";
import { appProject, ownFrom, usesNox } from "./app";
import { circleAmong, namedIn, usedIn } from "./circle";
import { isUnsure, onceKnown } from "./known";
import { bring, needsOf } from "./foreign";
import { isHtml, jsxOfHtml } from "./from-html";
import { hasCode, isPlain, rootsOf, textSnippet, tsxOf } from "./snippet";
import {
  comesBack,
  deniedOffline,
  areLoose,
  isLoose,
  copyInto,
  getSession,
  getState,
  isRemovable,
  nameIn,
  notify,
  removeLayers,
  run,
  runCode,
  separateCopies,
  wholeModel,
} from "./store";
import { indexOf, outermost, parentOf, pathTo } from "./tree";

/** What was copied last on this page. The system clipboard has the same as text. */
let clip:
  | {
      file: string;
      ids: string[];
      revision: string;
      text: string;
      texts: string[];
      /** The components in it, as far as Studio knew them. */
      used: string[];
      /** What it was copied from, for what is around each layer and what the file imports. */
      home: Model;
      source: string;
      /** The container it was cut from, where it goes back to if nothing is selected. */
      from?: string;
    }
  | undefined;

const textsOf = (ids: readonly string[]) => {
  const { source, model } = getState();
  return ids.map((id) => tsxOf(source, model.layers, id));
};
const textOf = (ids: readonly string[]) => textsOf(ids).join("\n");
const counted = (n: number) => (n === 1 ? "1 layer" : `${n} layers`);

/** Remember the selection and return its TSX. */
export function copySelection() {
  const { source, model, selection } = getState();
  const ids = outermost(model.layers, selection);
  if (!ids.length) return;
  const text = textOf(ids);
  const used = ids.flatMap((id) => usedIn(model.layers, id));
  const { file, revision, layers } = model;
  const texts = textsOf(ids);
  const home = { ...wholeModel(), layers };
  clip = { file, ids, revision, text, texts, used, home, source };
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

/**
 * What the copy takes from its file besides Nox. Only known when it is pasted, because Studio can
 * learn what the app has after something was copied.
 */
const needsOfClip = () =>
  needsOf(clip!.home, clip!.source, appProject(), clip!.ids);
const usedInClip = () => [
  ...clip!.used,
  ...needsOfClip().uses.flatMap((use) => ownFrom(use)?.declared ?? []),
];

/** After the selection, or inside it when it is another container that can hold the elements. */
function placeFor(
  names: readonly (string | Layer)[],
  copied: readonly string[],
): Place | undefined {
  const { model, selection } = getState();
  const { layers } = model;
  const nameOf = (item: string | Layer) =>
    typeof item === "string" ? item : (item.project ?? "Box");
  if (names.every((item) => fitsRoot(layers, nameOf(item))))
    return { parent: ROOT };
  const holds = (l: Layer | undefined): l is Layer =>
    !!l &&
    names.every(
      (name) => !refusal(layers, l, name, undefined, clip?.home.layers),
    );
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
  const { selection } = getState();
  const only = selection.length === 1 ? byId(selection[0]) : undefined;
  // A copy goes next to the element itself, whatever that takes.
  const isItself = clip?.text === given && clip.ids.includes(only?.id ?? "");
  if (!isItself && isUnsure(only))
    return onceKnown(only, () => pasteNow(given));
  return pasteNow(given);
}
function pasteNow(text: string) {
  const { model } = getState();
  const { layers, revision, file } = model;
  const same = clip && clip.text === text.replace(/\r\n/g, "\n");
  // What a page or an editor has is HTML, which is not JSX as it is.
  const given = !same && isHtml(text) ? jsxOfHtml(text) : text;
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
    // Studio's own copy of HTML has more than what may come from anywhere.
    rootsOf(given, !same) ??
    (whole ? ids.map((id) => layers[indexOf(layers, id)].name) : undefined);
  const [, tag] = /^\s*<([A-Za-z]\w*)/.exec(given) ?? [];
  const circle = circleAmong(same ? usedInClip() : namedIn(given));
  if (circle) return notify(circle);
  if (!roots && same && !whole) return pasteForeign();
  if (!roots && tag) {
    const { selection } = getState();
    const at = layers[Math.max(0, indexOf(layers, selection.at(-1) ?? ""))];
    // A cell of a table has a place of its own, which says more.
    const misplaced = at && isPart(tag) && refusal(layers, at, tag);
    if (misplaced || !at)
      return notify(
        misplaced || "Only Nox components and plain HTML can be pasted.",
      );
    // The edit server refuses it, and knows which part of it is the reason.
    return run({ type: "paste", id: at.id, source: given });
  }
  const plain = usesNox() ? "Text" : "p";
  const source = roots ? given : textSnippet(given, plain);
  const names = roots ?? [plain];
  const place = placeFor(names, ids);
  if (!place) {
    const [root] = layers;
    return notify(
      (root &&
        names.map((n) => refusal(layers, root, n)).find((reason) => reason)) ??
        "Select a container to paste into, such as a Stack or Box.",
    );
  }
  // A copy next to the element goes on to its place, which works neither for one that nothing can
  // be next to nor for a place in the element itself. Those start with what they look like now.
  const into = pathTo(layers, place.parent).map((l) => l.id);
  const itself = ids.some((id) => into.includes(id));
  const direct = whole && !itself && ids.every((id) => isLoose(byId(id)));
  if (direct) return copyInto(ids, place);
  // The place is only right for the element itself. What is in it has to be allowed there as well.
  const home = whole && itself && byId(place.parent);
  for (const id of home ? ids : []) {
    const reason = refusal(layers, home as Layer, byId(id)!);
    if (reason) return notify(reason);
  }
  // What is around the element has the same values for a copy inside.
  if (whole && itself && !isPlain(source)) return pasteInside(ids, place);
  if (whole && !rootsOf(given)) return pasteForeign();
  if (whole && hasCode(source))
    return notify(
      "This layer uses code of its place, so a copy of it can only go inside of it.",
    );
  // A handler comes from Studio itself, and not from anything that is on the clipboard.
  // So does an address of another site.
  if (same && !hasCode(source) && (!isPlain(source) || hasAddress(source)))
    return pasteForeign();
  if (hasCode(source)) return notify(usesCode(!!same));
  const added = run(
    { type: "paste", id: place.parent, index: place.index, source },
    { follow: "new", summary: `Paste ${counted(names.length)}` },
  );
  // Nobody sees what is on the clipboard, and it can come from anywhere.
  if (!roots)
    void added?.then(
      (ok) => ok && notify(`Pasted the text of the clipboard as a ${plain}.`),
    );
  return added;
}

/** Why code does not come along. Only what Studio copied itself is known to be from a screen. */
const usesCode = (own: boolean) =>
  `This ${own ? "was copied from another screen" : "is from outside Studio"} and uses its code. Only fixed properties can be pasted.`;
/** Whether a copy can have what `paste` refuses, as it can load something from elsewhere. */
const hasAddress = (tsx: string) =>
  /\b(?:src|srcSet|poster|action|formAction)=|\b(?:url|image|image-set|src|expression)\(|@import|-moz-binding/i.test(
    tsx,
  );
const byId = (id: string) => {
  const { layers } = getState().model;
  return layers[indexOf(layers, id)] as Layer | undefined;
};
/** Paste elements with their code into one of them. */
async function pasteInside(ids: readonly string[], { parent, index }: Place) {
  const { revision } = getState().model;
  const saved = runCode(
    textsOf(ids).map((code, i) => ({
      type: "insert_jsx" as const,
      id: parent,
      code,
      ...(index !== undefined && { index: index + i }),
    })),
    `Paste ${counted(ids.length)}`,
    revision,
    { follow: "new" },
  );
  if (!(await saved)) return;
  const { model, selection } = getState();
  await separateCopies(selection, model.revision, saved);
}

/** Paste components of the app with the imports that they need here. */
function pasteForeign() {
  const { ids, home } = clip!;
  const { layers: from } = home;
  const needs = needsOfClip();
  const { model, source } = getState();
  const { layers, revision, file } = model;
  if (needs.problem !== undefined && clip!.file !== file)
    return notify(needs.problem);
  const texts = clip!.texts;
  if (texts.some((text) => hasCode(text))) return notify(usesCode(true));
  const roots = ids.map((id) => from[indexOf(from, id)]);
  const place = placeFor(roots, []);
  if (!place) {
    const [root] = layers;
    const reasons = roots.map(
      (l) => root && refusal(layers, root, l, undefined, from),
    );
    return notify(
      reasons.find((reason) => reason) ??
        "Select a container to paste into, such as a Stack or Box.",
    );
  }
  const brought = bring(needs.uses, texts, {
    file,
    source,
    project: appProject(),
  });
  return runCode(
    [
      ...brought.commands,
      ...brought.texts.map((code, i) => ({
        type: "insert_jsx" as const,
        id: place.parent,
        code,
        ...(place.index !== undefined && { index: place.index + i }),
      })),
    ],
    `Paste ${counted(ids.length)}`,
    revision,
    { follow: "new" },
  );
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
