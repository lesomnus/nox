import { useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@lesomnus/nox";
import { insertAtSelection, insertTarget } from "../canvas/edits";
import { Glyph } from "../icons";
import { layersOf, setState, useStudio } from "../state/store";
import { pathTo } from "../state/tree";
import { fits } from "../state/nesting";
import { search } from "./components";

/** Add a component next to the selection without leaving the keyboard. */
export function QuickInsert() {
  const open = useStudio((s) => s.dialog === "insert");
  const layers = useStudio(layersOf);
  const target = useStudio(() => insertTarget());
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open]);
  // Offer what fits the selection or one of the containers around it.
  const around = target ? pathTo(layers, target.id) : [];
  const found = search(query).filter(({ name }) =>
    around.some((l) => fits(layers, l, name)),
  );
  const close = () => setState({ dialog: undefined });
  const run = (name?: string) => {
    if (!name) return;
    close();
    insertAtSelection(name);
  };
  const index = Math.min(active, found.length - 1);
  return (
    <Dialog open={open} onClose={close} initialFocus={input} className="quick">
      <DialogHeader>
        <DialogTitle>
          {target ? `Insert into ${target.name}` : "Insert component"}
        </DialogTitle>
      </DialogHeader>
      <DialogBody>
        <input
          ref={input}
          role="combobox"
          aria-label="Find a component"
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={found[index] && `${id}-${found[index].name}`}
          placeholder="Row, text, button…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && found.length) {
              e.preventDefault();
              setActive((index + step + found.length) % found.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(found[index]?.name);
            }
          }}
        />
        <ul id={id} role="listbox" aria-label="Components">
          {found.map(({ name, label, component, description }, i) => (
            <li
              key={name}
              id={`${id}-${name}`}
              role="option"
              aria-selected={i === index}
              onPointerMove={() => setActive(i)}
              onClick={() => run(name)}
            >
              <Glyph name={name} />
              <span>{label}</span>
              <small>
                {description ?? (label === component ? "" : component)}
              </small>
            </li>
          ))}
          {!found.length && <li className="panel-empty">No match here.</li>}
        </ul>
      </DialogBody>
    </Dialog>
  );
}
