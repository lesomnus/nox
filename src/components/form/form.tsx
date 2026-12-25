import {
  cloneElement,
  createElement,
  isValidElement,
  useId,
  type ComponentPropsWithRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  LayoutStyle,
  splitItem,
  type LayoutItemProps,
} from "../../primitives/layout-props";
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

/** `width="fill"` lets fields in a row share its space. */
export type FormFieldProps = ComponentPropsWithRef<"div"> &
  LayoutItemProps & {
    label: string;
    /**
     * Associate the label with a native input's id. A native control that is the only child needs
     * none, unless it has a name of its own. Custom controls own their label.
     */
    htmlFor?: string;
    fullWidth?: boolean;
    /** Display the required-field marker next to the label. */
    required?: boolean;
    /** The caller compares the draft with its last saved value. */
    dirty?: boolean;
  };

/** The native control that a field is about, if it is alone and has no name yet. */
function onlyControl(children: ReactNode) {
  if (!isValidElement<Record<string, unknown>>(children)) return undefined;
  const { type, props } = children;
  const native = type === "input" || type === "textarea" || type === "select";
  const named = props["aria-label"] || props["aria-labelledby"];
  return native && !named && props.type !== "hidden" ? children : undefined;
}

export function FormField({
  label,
  htmlFor,
  fullWidth = false,
  required = false,
  dirty = false,
  className = "",
  style,
  children,
  ...props
}: FormFieldProps) {
  const ownId = useId();
  const [item, rest] = splitItem(props);
  const placed = new LayoutStyle().item(item);
  const control = htmlFor ? undefined : onlyControl(children);
  const id = control ? ((control.props.id as string) ?? ownId) : htmlFor;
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
      {...rest}
      className={placed.className(`${layout.row} ${styles.field} ${className}`)}
      style={placed.style(style)}
      data-full-width={fullWidth || undefined}
      data-dirty={dirty || undefined}
    >
      {id ? (
        <label className={layout.term} htmlFor={id}>
          {content}
        </label>
      ) : (
        <span className={layout.term}>{content}</span>
      )}
      <div
        data-nox-form-control=""
        className={`${layout.details} ${styles.control}`}
      >
        {control ? cloneElement(control, { id }) : children}
      </div>
    </div>
  );
}
