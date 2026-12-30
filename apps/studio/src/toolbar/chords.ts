import { align } from "../canvas/align";
import { alignments } from "../state/align";
import { toggleHidden, toggleLocked } from "../state/aside";
import { onSelection } from "../state/store";
import { copyProperties, pasteProperties } from "../state/properties";

type Press = Pick<
  KeyboardEvent,
  "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "getModifierState"
>;
/**
 * The modifiers of a press and its key, such as `Mod+Alt+KeyC`. It takes the place of the key, because
 * Alt and Shift change what the key types. AltGr types characters and is no Ctrl+Alt.
 */
export function chordOf(e: Press) {
  if (e.getModifierState("AltGraph")) return "";
  return [
    ...(e.ctrlKey || e.metaKey ? ["Mod"] : []),
    ...(e.altKey ? ["Alt"] : []),
    ...(e.shiftKey ? ["Shift"] : []),
    e.code,
  ].join("+");
}

/** What takes exactly these keys and is about the selected layers. */
const chords: Readonly<Record<string, () => unknown>> = {
  "Mod+Alt+KeyC": copyProperties,
  "Mod+Alt+KeyV": () => pasteProperties(),
  "Mod+Shift+KeyL": () => toggleLocked(),
  "Mod+Shift+KeyH": () => toggleHidden(),
  ...Object.fromEntries(
    alignments.map(({ keys, ...alignment }) => [
      [...keys.slice(0, -1), `Key${keys.at(-1)}`].join("+"),
      () => align(alignment),
    ]),
  ),
};
/** The action for a press, or undefined if it is none of these. */
export function chordAction(e: Press): (() => unknown) | undefined {
  const chord = chordOf(e);
  if (!Object.hasOwn(chords, chord)) return;
  return () => onSelection(chords[chord]);
}
