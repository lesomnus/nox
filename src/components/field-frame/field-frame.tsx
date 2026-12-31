import {
  useContext,
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
} from "react";
import type { FormFieldProps } from "../form/form";
import { FormControlContext } from "../form/form-control-context";
import styles from "./field-frame.module.css";

type NativeInput = ComponentPropsWithRef<"input">;

/** The attributes of the input in a field that brings its own label. */
type InputPart = Pick<
  NativeInput,
  | "name"
  | "form"
  | "disabled"
  | "readOnly"
  | "autoFocus"
  | "autoComplete"
  | "placeholder"
  | "min"
  | "max"
  | "step"
  | "list"
  | "value"
  | "defaultValue"
> & {
  /** The input itself, such as for the focus. The other attributes are those of the field. */
  controlRef?: Ref<HTMLInputElement>;
};

/** What a FormField takes, except for its control. */
export type FieldPart = Omit<
  FormFieldProps,
  "children" | "htmlFor" | keyof InputPart | "onChange"
>;

/** Separates the attributes of the input from those of the field around it. */
export function splitInput<P extends InputPart & { required?: boolean }>({
  name,
  form,
  disabled,
  readOnly,
  autoFocus,
  autoComplete,
  placeholder,
  min,
  max,
  step,
  list,
  value,
  defaultValue,
  controlRef,
  ...field
}: P) {
  const input: NativeInput = {
    ref: controlRef,
    required: field.required,
    ...{ name, form, disabled, readOnly, autoFocus, autoComplete },
    ...{ placeholder, min, max, step, list, value, defaultValue },
  };
  return [input, field] as const;
}

/**
 * An input with something beside it, in the surface that a FormField gives to a plain input. The
 * label, the hint and the error of the field reach the input.
 */
export function FieldFrame({
  input,
  start,
  end,
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"span">, "children"> & {
  input: NativeInput;
  start?: ReactNode;
  end?: ReactNode;
}) {
  const field = useContext(FormControlContext);
  return (
    <span
      {...props}
      className={`${styles.frame} ${className}`}
      data-nox-field-frame=""
      data-nox-focus-ring=""
      data-nox-focus-group=""
      data-disabled={input.disabled || undefined}
    >
      {start}
      <input
        {...input}
        id={field?.id}
        aria-describedby={
          [input["aria-describedby"], field?.describedBy]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-invalid={field?.invalid || undefined}
      />
      {end}
    </span>
  );
}
