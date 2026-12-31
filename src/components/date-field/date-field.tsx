import type { ChangeEventHandler, InputHTMLAttributes, Ref } from "react";
import { splitInput, type FieldPart } from "../field-frame/field-frame";
import { FormField } from "../form/form";
import styles from "./date-field.module.css";

export type DateFieldProps = FieldPart &
  Pick<
    InputHTMLAttributes<HTMLInputElement>,
    "name" | "form" | "disabled" | "readOnly" | "autoFocus" | "autoComplete"
  > & {
    /** `2026-03-09`. An empty text is no date. */
    value?: string;
    defaultValue?: string;
    /** Gets the same text, and an empty one until the date is complete. */
    onValueChange?: (value: string) => void;
    onChange?: ChangeEventHandler<HTMLInputElement>;
    /** The first value that is allowed, written like `value`. */
    min?: string;
    /** The last value that is allowed. */
    max?: string;
    /** The input itself, such as for the focus. The other attributes are those of the field. */
    controlRef?: Ref<HTMLInputElement>;
  };
type WithSeconds = {
  /** Between two times, in seconds. With less than 60 there are seconds to enter. */
  step?: number;
};
/** `value` is `14:30`. */
export type TimeFieldProps = DateFieldProps & WithSeconds;
/** `value` is `2026-03-09T14:30`, without a time zone. */
export type DateTimeFieldProps = DateFieldProps & WithSeconds;

function NativeField({
  type,
  onValueChange,
  onChange,
  ...props
}: TimeFieldProps & { type: "date" | "time" | "datetime-local" }) {
  const [input, field] = splitInput(props);
  return (
    <FormField {...field}>
      <input
        {...input}
        type={type}
        className={styles.input}
        onChange={(event) => {
          onChange?.(event);
          onValueChange?.(event.currentTarget.value);
        }}
      />
    </FormField>
  );
}

/** A day in a form, with the calendar of the browser. */
export function DateField(props: DateFieldProps) {
  return <NativeField {...props} type="date" />;
}

/** A time of day in a form. */
export function TimeField(props: TimeFieldProps) {
  return <NativeField {...props} type="time" />;
}

/** A day with a time in a form. */
export function DateTimeField(props: DateTimeFieldProps) {
  return <NativeField {...props} type="datetime-local" />;
}
