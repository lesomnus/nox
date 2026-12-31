import {
  useId,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { IconFrame, PlusIcon } from "../../icons";
import { useMergedRef } from "../../primitives/use-below";
import { Button } from "../button/button";
import {
  FieldFrame,
  splitInput,
  type FieldPart,
} from "../field-frame/field-frame";
import { FormField } from "../form/form";
import { filled } from "../tone/tone";
import styles from "./number-field.module.css";

export type NumberFieldProps = FieldPart &
  Pick<
    InputHTMLAttributes<HTMLInputElement>,
    | "name"
    | "form"
    | "disabled"
    | "readOnly"
    | "autoFocus"
    | "autoComplete"
    | "placeholder"
    | "min"
    | "max"
  > & {
    /** What is in the input: digits with a point, in every language. Empty without a number. */
    value?: string | number;
    defaultValue?: string | number;
    /** Gets the same text. An empty one means that there is no number yet. */
    onValueChange?: (value: string) => void;
    onChange?: ChangeEventHandler<HTMLInputElement>;
    /** The distance between two values, 1 without it. `"any"` allows every fraction. */
    step?: number | string;
    /** Behind the number, such as "kg" or "days". */
    unit?: ReactNode;
    /** Buttons for one step less and one more, which help on a touch screen. */
    stepper?: boolean;
    /** The input itself, such as for the focus. The other attributes are those of the field. */
    controlRef?: Ref<HTMLInputElement>;
  };

/** The keyboard of a phone. The one for numbers has no minus sign on some. */
const keyboard = ({ min, step }: Pick<NumberFieldProps, "min" | "step">) =>
  min === undefined || Number(min) < 0
    ? undefined
    : step === undefined || Number.isInteger(Number(step))
      ? "numeric"
      : "decimal";

const setValue = (input: HTMLInputElement, value: string) =>
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(input, value);

/** A number in a form, with its label. */
export function NumberField({
  onValueChange,
  onChange,
  unit,
  stepper = false,
  controlRef,
  ...props
}: NumberFieldProps) {
  const unitId = useId();
  const [element, attach] = useMergedRef(controlRef);
  const [input, field] = splitInput(props);
  const free = !input.disabled && !input.readOnly;

  function step(by: 1 | -1) {
    const node = element.current;
    if (!node) return;
    if (node.step === "any") {
      const next = Number(node.value) + by;
      if (
        (node.max !== "" && next > Number(node.max)) ||
        (node.min !== "" && next < Number(node.min))
      )
        return;
      setValue(node, String(next));
    } else if (by > 0) node.stepUp();
    else node.stepDown();
    node.dispatchEvent(new Event("input", { bubbles: true }));
  }

  return (
    <FormField {...field}>
      <FieldFrame
        className={styles.frame}
        onClick={(event) => {
          // The unit belongs to the input.
          if (event.target === event.currentTarget) element.current?.focus();
        }}
        input={{
          ...input,
          ref: attach,
          type: "number",
          inputMode: keyboard(props),
          "aria-describedby": filled(unit) ? unitId : undefined,
          onChange: (event) => {
            onChange?.(event);
            onValueChange?.(event.currentTarget.value);
          },
          // Scrolling the page would change the number under the pointer.
          onWheel: (event) => {
            if (document.activeElement === event.currentTarget)
              event.currentTarget.blur();
          },
        }}
        end={
          <>
            {filled(unit) && (
              <span id={unitId} className={styles.unit}>
                {unit}
              </span>
            )}
            {stepper && (
              // The arrow keys do the same, and a screen reader has its own way to step.
              <span className={styles.stepper} aria-hidden="true">
                <Button
                  variant="toolbar"
                  iconOnly
                  tabIndex={-1}
                  disabled={!free}
                  onClick={() => step(-1)}
                  aria-label="−"
                >
                  <IconFrame>
                    <path d="M3.5 8h9" />
                  </IconFrame>
                </Button>
                <Button
                  variant="toolbar"
                  iconOnly
                  tabIndex={-1}
                  disabled={!free}
                  onClick={() => step(1)}
                  aria-label="+"
                >
                  <PlusIcon />
                </Button>
              </span>
            )}
          </>
        }
      />
    </FormField>
  );
}
