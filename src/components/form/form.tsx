import {
  createElement,
  type ComponentPropsWithRef,
  type CSSProperties,
} from "react";
import layout from "../field-layout/field-layout.module.css";
import styles from "./form.module.css";

export type FormProps = {
  columns?: 1 | 2 | 3 | readonly number[];
} & (
  | ({ as?: "form" } & ComponentPropsWithRef<"form">)
  | ({ as: "fieldset" } & ComponentPropsWithRef<"fieldset">)
);

/** Compact native form layout; validation and submission stay with the caller. */
export function Form({
  as = "form",
  columns = 2,
  className = "",
  style,
  ...props
}: FormProps) {
  return createElement(as, {
    ...props,
    className: `${layout.fields} ${styles.form} ${className}`,
    style: {
      "--field-columns": typeof columns === "number" ? columns : columns.length,
      gridTemplateColumns:
        typeof columns === "number"
          ? undefined
          : columns.map((weight) => `minmax(0, ${weight}fr)`).join(" "),
      ...style,
    } as CSSProperties,
  });
}

export type FormFieldProps = ComponentPropsWithRef<"div"> & {
  label: string;
  /** Associate the label with a native input's id. Custom controls own their label. */
  htmlFor?: string;
  fullWidth?: boolean;
  /** Display the required-field marker next to the label. */
  required?: boolean;
  /** The caller compares the draft with its last saved value. */
  dirty?: boolean;
};

export function FormField({
  label,
  htmlFor,
  fullWidth = false,
  required = false,
  dirty = false,
  className = "",
  children,
  ...props
}: FormFieldProps) {
  const content = required ? (
    <span>
      {label}
      <svg
        className={styles.requiredMark}
        data-form-required=""
        aria-hidden="true"
        viewBox="0 0 12 12"
        fill="currentColor"
      >
        <path d="M6 .7 7.6 4l3.6.5-2.6 2.6.6 3.6L6 9l-3.2 1.7.6-3.6L.8 4.5l3.6-.5Z" />
      </svg>
    </span>
  ) : (
    label
  );
  return (
    <div
      {...props}
      className={`${layout.row} ${styles.field} ${className}`}
      data-full-width={fullWidth || undefined}
      data-dirty={dirty || undefined}
    >
      {htmlFor ? (
        <label className={layout.term} htmlFor={htmlFor}>
          {content}
        </label>
      ) : (
        <span className={layout.term}>{content}</span>
      )}
      <div
        data-nox-form-control=""
        className={`${layout.details} ${styles.control}`}
      >
        {children}
      </div>
    </div>
  );
}
