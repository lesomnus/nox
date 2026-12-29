import {
  useId,
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
} from "react";
import { Checkbox, type CheckboxProps } from "../checkbox/checkbox";
import { Switch, type SwitchProps } from "../switch/switch";
import { filled } from "../tone/tone";
import styles from "./control-field.module.css";

type FieldProps = Omit<
  ComponentPropsWithRef<"label">,
  "onChange" | "children" | "htmlFor" | "form"
> & {
  /** Names the control. It is on the screen, and a press on it changes the control. */
  label: ReactNode;
  /** One or two lines about it, which a screen reader reads after the name. */
  description?: ReactNode;
  disabled?: boolean;
};

export type SwitchFieldProps = FieldProps &
  Pick<SwitchProps, "checked" | "onChange" | "pending" | "variant"> & {
    /** The switch itself, such as for the focus. The other attributes are those of the row. */
    controlRef?: Ref<HTMLButtonElement>;
  };

export type CheckboxFieldProps = FieldProps &
  Pick<
    CheckboxProps,
    | "checked"
    | "defaultChecked"
    | "onChange"
    | "indeterminate"
    | "required"
    | "name"
    | "value"
    | "form"
  > & {
    /** The input itself, such as for the focus. The other attributes are those of the row. */
    controlRef?: Ref<HTMLInputElement>;
  };

/** The label is around the control, so a press anywhere on the row reaches it. */
function Row({
  label,
  description,
  disabled,
  at,
  control,
  className = "",
  ...props
}: Omit<FieldProps, "ref"> & {
  ref?: Ref<HTMLLabelElement>;
  at: "start" | "end";
  control: (ids: {
    "aria-labelledby": string;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const described = filled(description);
  return (
    <label
      {...props}
      className={`${styles.field} ${className}`}
      data-disabled={disabled || undefined}
      data-control={at}
    >
      <span className={styles.text}>
        <span id={`${id}-label`}>{label}</span>
        {described && (
          <span id={`${id}-description`} className={styles.description}>
            {description}
          </span>
        )}
      </span>
      <span className={styles.control}>
        {control({
          "aria-labelledby": `${id}-label`,
          "aria-describedby": described ? `${id}-description` : undefined,
        })}
      </span>
    </label>
  );
}

/** One setting that is on or off, in a row with its text. */
export function SwitchField({
  checked,
  onChange,
  pending,
  variant,
  controlRef,
  ...props
}: SwitchFieldProps) {
  return (
    <Row
      {...props}
      at="end"
      control={(ids) => (
        <Switch
          {...ids}
          ref={controlRef}
          label={typeof props.label === "string" ? props.label : ""}
          checked={checked}
          onChange={onChange}
          pending={pending}
          variant={variant}
          disabled={props.disabled}
        />
      )}
    />
  );
}

/** Consent, or one of several that can be chosen, in a row with its text. */
export function CheckboxField({
  checked,
  defaultChecked,
  onChange,
  indeterminate,
  required,
  name,
  value,
  form,
  controlRef,
  ...props
}: CheckboxFieldProps) {
  return (
    <Row
      {...props}
      at="start"
      control={(ids) => (
        <Checkbox
          {...ids}
          {...{ checked, defaultChecked, onChange, indeterminate }}
          {...{ required, name, value, form }}
          ref={controlRef}
          disabled={props.disabled}
        />
      )}
    />
  );
}
