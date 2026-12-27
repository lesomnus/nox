import { useId, useRef, useState } from "react";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { appInfo } from "../state/app";
import {
  editClasses,
  getState,
  groupId,
  idsOf,
  layerById,
  nameIn,
  notify,
  whenFree,
} from "../state/store";
import { isVariant } from "../state/tailwind";
import { enterField, reset, Row, useLeaving, type FieldProps } from "./fields";
import { isMixed } from "./merge";
import { labelOf } from "./sections";

/** Whether the classes of a layer are shown one by one, as utilities of Tailwind are used. */
export const hasClasses = ({ field }: FieldProps) =>
  field.name === "className" && appInfo().tailwind && !isMixed(field);

const split = (text: string) => text.split(/\s+/).filter(Boolean);

/** Adds to what the layers have by now, which somebody else may have changed. */
function addClasses(
  ids: readonly string[],
  revision: string,
  names: readonly string[],
) {
  const state = getState();
  const there = ids
    .map((id) => nameIn(id, revision, state.model.revision))
    .filter((id) => layerById(state, id));
  if (!there.length) {
    notify(
      `The layer is gone, so “${names.join(" ")}” was not added.`,
      "error",
    );
    return Promise.resolve(false);
  }
  return editClasses(groupId(there), { add: names });
}

/** The classes of an element as chips. The class list keeps its order. */
export function ClassesField({ layer, field }: FieldProps) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const classes = split(String(field.value ?? ""));
  const { utilities } = appInfo();
  const fixed = (name: string) => isVariant(name, utilities?.prefix);
  const remove = (name: string) =>
    void editClasses(layer.id, { remove: [name] });
  /** What is being added, until somebody types on. */
  const adding = useRef<string>(undefined);
  const type = (text: string) => {
    adding.current = undefined;
    setDraft(text);
  };
  const add = async () => {
    const names = split(draft);
    if (!names.length) return type("");
    if (adding.current === draft) return;
    adding.current = draft;
    const wanted = () => adding.current === draft;
    const { revision } = getState().model;
    const write = async () => {
      if (wanted()) setDraft("");
      return addClasses(idsOf(layer.id), revision, names);
    };
    const added = await whenFree(write, wanted);
    if (!wanted()) return;
    // Nothing that was typed goes away with a refusal.
    if (!added) setDraft(draft);
    adding.current = undefined;
  };
  useLeaving(() => void add());
  return (
    <Row
      label={labelOf(field.name, layer)}
      htmlFor={id}
      onReset={reset(layer, field)}
    >
      <div className="classes">
        {classes.length > 0 && (
          <ul aria-label="Classes">
            {classes.map((name, index) => (
              <li
                key={index + name}
                data-fixed={fixed(name) || undefined}
                title={
                  fixed(name)
                    ? "It counts for some widths or states only. Change it in the source."
                    : undefined
                }
              >
                <code>{name}</code>
                {!fixed(name) && (
                  <button
                    type="button"
                    data-nox-focus-ring=""
                    aria-label={`Remove class ${name}`}
                    onClick={() => remove(name)}
                  >
                    <CloseIcon size={10} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <input
          id={id}
          type="text"
          aria-label="Add class"
          placeholder="Add class"
          spellCheck={false}
          autoCapitalize="off"
          data-idle={!draft}
          value={draft}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            // Often there is more than one to add, so only an empty field is done.
            if (e.key === "Enter")
              if (draft.trim()) void add();
              else enterField(e.currentTarget, true);
            if (e.key === "Escape") type("");
            // Deletes the last class like the last letter before it.
            if (
              e.key === "Backspace" &&
              !draft &&
              classes.length &&
              !fixed(classes.at(-1)!)
            )
              remove(classes.at(-1)!);
          }}
          onBlur={() => void add()}
        />
      </div>
    </Row>
  );
}
