import { useEffect, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { isAddressHere } from "../client/place";
import { appInfo } from "../state/app";
import {
  savePreviewStates,
  showPreview,
  statesOf,
} from "../state/preview-states";
import {
  getState,
  nameOf,
  notify,
  placeNow,
  setState,
  shownPreview,
  useStudio,
  type PreviewState,
} from "../state/store";

/** The object that the text describes, or why it does not. */
function parse(text: string): Record<string, unknown> | string {
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value
      : 'Write an object, such as { "name": "Lin" }.';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

type Draft = { name: string; text: string; address?: string };
const usual = ["Default", "Empty", "Loading", "Error"];
const isFree = (drafts: readonly Draft[]) => (name: string) =>
  !drafts.some((d) => d.name.trim() === name);
function freeName(drafts: readonly Draft[]) {
  const counted = drafts.map((_, i) => `State ${i + 1}`);
  const names = [...usual, ...counted, `State ${drafts.length + 1}`];
  return names.find(isFree(drafts))!;
}
const written = (props: object) =>
  Object.keys(props).length ? JSON.stringify(props, null, 2) : "{\n  \n}";

/** What the canvas passes to the screen. The app and its files do not hear of it. */
export function StatesDialog() {
  const open = useStudio((s) => s.dialog === "states");
  const file = useStudio((s) => s.model.file);
  const component = useStudio((s) => s.component);
  const place = useStudio(placeNow);
  const sample = useStudio((s) => s.opening?.sample);
  const usualPlace = useStudio((s) => s.address ?? s.place?.path ?? "/");
  const [drafts, setDrafts] = useState<readonly Draft[]>([]);
  const [chosen, setChosen] = useState(0);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  const wanted = component ? [] : (appInfo().screenProps?.[file] ?? []);
  // Something to fill in, rather than an empty field.
  const needed = wanted.filter((p) => !p.optional && !p.handler);
  const start = written(
    component
      ? Object.fromEntries(
          // Functions and elements come from the use of the component.
          Object.entries(sample ?? {}).filter(
            ([, value]) => typeof value !== "object",
          ),
        )
      : Object.fromEntries(
          needed.map(({ name, sample = null }) => [name, sample]),
        ),
  );
  useEffect(() => {
    if (!open) return;
    const saved = statesOf(getState());
    setProblem(undefined);
    setDrafts(
      saved.length
        ? saved.map(({ name, props, address }) => ({
            name,
            text: written(props),
            address,
          }))
        : [{ name: usual[0], text: start }],
    );
    setChosen(Math.max(0, saved.indexOf(shownPreview(getState())!)));
  }, [open]);
  const draft = drafts[chosen] as Draft | undefined;
  const change = (patch: Partial<Draft>) => {
    setDrafts(drafts.map((d, i) => (i === chosen ? { ...d, ...patch } : d)));
    setProblem(undefined);
  };
  const close = () => setState({ dialog: undefined });
  async function copyForSetup() {
    const props = parse(draft?.text ?? "");
    if (typeof props === "string") return setProblem(props);
    const own = JSON.stringify({ props }, null, 2);
    await navigator.clipboard
      .writeText(`${JSON.stringify(file)}: ${own},\n`)
      .then(
        () => notify("Copied. Paste it into screens in the setup module."),
        () => setProblem("The browser does not let Studio copy."),
      );
  }
  async function submit() {
    const states: PreviewState[] = [];
    for (const [i, { name, text, address = "" }] of drafts.entries()) {
      const props = parse(text);
      const at = address.trim();
      const wrong = !name.trim()
        ? "A state needs a name."
        : !isFree(drafts.slice(0, i))(name.trim())
          ? `Two states have the name “${name.trim()}”.`
          : at && !isAddressHere(at)
            ? "An address of the app begins with a slash."
            : typeof props === "string" && props;
      if (wrong || typeof props === "string") {
        setChosen(i);
        return setProblem(wrong || undefined);
      }
      states.push({ name: name.trim(), props, ...(at && { address: at }) });
    }
    try {
      await savePreviewStates(place, states);
      if (states[chosen]) showPreview(states[chosen].name);
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      initialFocus={field}
      className="states-dialog"
    >
      <DialogHeader>
        <DialogTitle>Preview states</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <p>
          What the canvas passes to {component ?? nameOf(file)} in different
          situations, as JSON. It stays on this machine and never gets into the
          file. A state can have an address of the app as well, such as{" "}
          <code>/orders?empty</code>. Functions and other values that JSON does
          not have belong in the setup module.
        </p>
        <div className="states-list" role="group" aria-label="States">
          {drafts.map(({ name }, i) => (
            <Button
              key={i}
              type="button"
              variant="outline"
              aria-pressed={i === chosen}
              onClick={() => setChosen(i)}
            >
              {name || "No name"}
            </Button>
          ))}
          <Button
            type="button"
            onClick={() => {
              const text = draft?.text ?? start;
              const { address } = draft ?? {};
              setDrafts([...drafts, { name: freeName(drafts), text, address }]);
              setChosen(drafts.length);
              setProblem(undefined);
            }}
          >
            Add state
          </Button>
        </div>
        {draft && (
          <>
            <div className="states-name">
              <input
                aria-label="Name of the state"
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
                onKeyDown={(e) => {
                  // That of an input method only ends a word.
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  void submit();
                }}
              />
              <Button
                type="button"
                onClick={() => {
                  setDrafts(drafts.filter((_, i) => i !== chosen));
                  setChosen(Math.max(0, chosen - 1));
                  setProblem(undefined);
                }}
              >
                Remove state
              </Button>
            </div>
            {!component && (
              <label className="states-address">
                <span>Address</span>
                <input
                  aria-label="Address of the state"
                  spellCheck={false}
                  placeholder={usualPlace}
                  value={draft.address ?? ""}
                  onChange={(e) => change({ address: e.target.value })}
                />
              </label>
            )}
            {wanted.length > 0 && (
              <ul aria-label="Properties of the screen">
                {wanted.map(({ name, type, optional }) => (
                  <li key={name}>
                    <code>
                      {name}
                      {optional ? "?" : ""}: {type}
                    </code>
                  </li>
                ))}
              </ul>
            )}
            <textarea
              ref={field}
              aria-label="Props as JSON"
              aria-invalid={!!problem || undefined}
              spellCheck={false}
              rows={10}
              value={draft.text}
              onChange={(e) => change({ text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey))
                  void submit();
              }}
            />
          </>
        )}
        {problem && <p role="alert">{problem}</p>}
      </DialogBody>
      <DialogFooter>
        {!component && (
          <Button
            type="button"
            className="states-copy"
            title="For everybody who works on the app. Paste it into screens in the setup module."
            onClick={() => void copyForSetup()}
          >
            Copy for the setup
          </Button>
        )}
        <Button type="button" onClick={close}>
          Cancel
        </Button>
        <Button type="button" variant="solid" onClick={() => void submit()}>
          Apply
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
