import { useId, useState } from "react";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { appInfo } from "../state/app";
import { setProps } from "../state/store";
import { isVariant } from "../state/tailwind";
import { reset, Row, type FieldProps } from "./fields";
import { isMixed } from "./merge";
import { labelOf } from "./sections";

/** Whether the classes of a layer are shown one by one, as utilities of Tailwind are used. */
export const hasClasses = ({ field }: FieldProps) =>
  field.name === "className" && appInfo().tailwind && !isMixed(field);

const split = (text: string) => text.split(/\s+/).filter(Boolean);

/** The classes of an element as chips. The class list keeps its order. */
export function ClassesField({ layer, field }: FieldProps) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const classes = split(String(field.value ?? ""));
  const { utilities } = appInfo();
  const fixed = (name: string) => isVariant(name, utilities?.prefix);
  const save = (next: readonly string[]) =>
    void setProps(layer.id, { className: next.join(" ") || undefined });
  const add = () => {
    const more = split(draft).filter((name) => !classes.includes(name));
    setDraft("");
    if (more.length) save([...classes, ...more]);
  };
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
                    onClick={() => save(classes.filter((_, i) => i !== index))}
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
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
            if (e.key === "Escape") setDraft("");
            // Deletes the last class like the last letter before it.
            if (
              e.key === "Backspace" &&
              !draft &&
              classes.length &&
              !fixed(classes.at(-1)!)
            )
              save(classes.slice(0, -1));
          }}
          onBlur={add}
        />
      </div>
    </Row>
  );
}
