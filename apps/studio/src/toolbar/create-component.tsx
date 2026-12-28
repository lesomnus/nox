import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { Glyph } from "../icons";
import {
  componentFor,
  createComponent,
  placesFor,
  type Home,
} from "../state/create-component";
import { useApp } from "../state/app";
import { forgetField } from "../state/guard";
import { nameOf, setState, useStudio } from "../state/store";
import "./new-screen.css";

/** Makes the selected layers a component of the app. */
export function CreateComponentDialog() {
  const open = useStudio((s) => s.dialog === "component");
  const file = useStudio((s) => s.model.file);
  const { components } = useApp().project;
  const [name, setName] = useState("");
  const [home, setHome] = useState<Home>("file");
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    setName("");
    setHome("file");
    setRefused(undefined);
  }, [open]);
  const close = () => setState({ dialog: undefined });
  const { name: typed, problem: wrong } = componentFor(name);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!typed) return input.current?.focus();
    if (busy) return;
    setBusy(true);
    setRefused(undefined);
    const problem = await createComponent(typed, home).finally(() =>
      setBusy(false),
    );
    if (problem) return setRefused(problem);
    close();
    // The name was typed for this component.
    forgetField();
  }
  const places = placesFor(typed ?? "New", file, components);
  const homes = [
    {
      value: "file" as const,
      label: places.near ? "With the others" : "A new file",
      description: typed
        ? places.file
        : places.near
          ? places.folder
          : "Next to this one",
      glyph: "Layer",
    },
    ...(places.near
      ? [
          {
            value: "near" as const,
            label: "Next to this one",
            description: typed ? places.near : "A new file",
            glyph: "Layer",
          },
        ]
      : []),
    {
      value: "here" as const,
      label: "This file",
      description: nameOf(file),
      glyph: "code",
    },
  ];
  return (
    <Dialog
      open={open}
      onClose={close}
      initialFocus={input}
      className="new-screen"
    >
      <form onSubmit={create}>
        <DialogHeader>
          <DialogTitle>Create component</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <label>
            <span>Name</span>
            <input
              ref={input}
              aria-invalid={!!wrong || undefined}
              aria-describedby={`${id}-name`}
              autoComplete="off"
              spellCheck={false}
              placeholder="StatCard"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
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
              (typed &&
                `Creates ${typed} in ${home === "here" ? nameOf(file) : (home === "near" && places.near) || places.file}.`) ??
              "What the layers use of this screen becomes properties of the component."}
          </p>
          <fieldset>
            <legend>Put it in</legend>
            {homes.map(({ value, label, description, glyph }) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-home`}
                  aria-label={label}
                  checked={home === value}
                  onChange={() => {
                    setHome(value);
                    setRefused(undefined);
                  }}
                />
                <Glyph name={glyph} size={18} />
                <strong>{label}</strong>
                <small>{description}</small>
              </label>
            ))}
          </fieldset>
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
            Create component
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
