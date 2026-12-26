import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { exposable, exposeAs, nameFor, type Exposable } from "../state/expose";
import { forgetField } from "../state/guard";
import {
  getState,
  layerById,
  nameOfLayer,
  setState,
  useStudio,
} from "../state/store";
import "./new-screen.css";

/** Makes something of the selected layer a property of the open component. */
export function MakePropertyDialog() {
  const open = useStudio((s) => s.dialog === "property");
  const component = useStudio((s) => s.component);
  const [given, setGiven] = useState<{ id: string; title: string }>();
  const [items, setItems] = useState<readonly Exposable[]>([]);
  const [chosen, setChosen] = useState<Exposable>();
  const [name, setName] = useState("");
  const [typed, setTyped] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const choose = (item: Exposable, layer: string, keep: boolean) => {
    const found = layerById(getState(), layer);
    setChosen(item);
    setRefused(undefined);
    if (found && !keep) setName(nameFor(item, found));
  };
  useEffect(() => {
    if (!open) return;
    const state = getState();
    const layer = layerById(state, state.selected);
    const all = layer ? exposable(layer) : [];
    if (!layer || !all.length) return setState({ dialog: undefined });
    setGiven({ id: layer.id, title: nameOfLayer(layer) });
    setItems(all);
    setTyped(false);
    choose(all[0], layer.id, false);
    // The name is selected, so that another one can be typed at once.
    requestAnimationFrame(() => input.current?.select());
  }, [open]);
  const close = () => setState({ dialog: undefined });
  const inside = chosen?.name === "children";
  const own = inside ? "children" : name.trim();
  const wrong =
    own && !/^[a-z][A-Za-z0-9]*$/.test(own)
      ? "Start with a small letter, and use only letters and digits."
      : undefined;
  async function make(event: FormEvent) {
    event.preventDefault();
    if (!own) return input.current?.focus();
    if (busy || wrong || !chosen || !given) return;
    setBusy(true);
    setRefused(undefined);
    const problem = await exposeAs(given.id, chosen.name, own).finally(() =>
      setBusy(false),
    );
    if (problem) return setRefused(problem);
    close();
    // The name was typed for this property.
    forgetField();
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      initialFocus={input}
      className="new-screen"
    >
      <form onSubmit={make}>
        <DialogHeader>
          <DialogTitle>Make a property</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <fieldset>
            <legend>From {given?.title}</legend>
            {items.map((item) => (
              <label key={item.name} className="new-screen-plain">
                <input
                  type="radio"
                  name={`${id}-what`}
                  aria-label={item.label}
                  checked={chosen?.name === item.name}
                  onChange={() => given && choose(item, given.id, typed)}
                />
                <strong>{item.label}</strong>
                <small>{item.value}</small>
              </label>
            ))}
          </fieldset>
          <label>
            <span>Name</span>
            <input
              ref={input}
              aria-invalid={!!wrong || undefined}
              aria-describedby={`${id}-name`}
              autoComplete="off"
              spellCheck={false}
              readOnly={inside}
              value={inside ? "children" : name}
              onChange={(e) => {
                setName(e.target.value);
                setTyped(true);
                setRefused(undefined);
              }}
            />
          </label>
          <p
            id={`${id}-name`}
            role={wrong ? "alert" : undefined}
            className={wrong ? "new-screen-problem" : "new-screen-hint"}
          >
            {wrong ??
              (inside
                ? `Every use of ${component} can hold something else. An empty one shows what is here now.`
                : `Every use of ${component} can have its own. A use without it keeps what is here now.`)}
          </p>
          {refused && (
            <p role="alert" className="new-screen-problem">
              {refused}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="solid" disabled={busy}>
            Make property
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
