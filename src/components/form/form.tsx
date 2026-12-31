import {
  cloneElement,
  createElement,
  isValidElement,
  useId,
  type ComponentPropsWithRef,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  LayoutStyle,
  splitItem,
  type LayoutItemProps,
} from "../../primitives/layout-props";
import { Checkbox } from "../checkbox/checkbox";
import { DatePicker } from "../date-picker/date-picker";
import { FieldFrame } from "../field-frame/field-frame";
import layout from "../field-layout/field-layout.module.css";
import { IconValueMenu } from "../icon-value-menu/icon-value-menu";
import { PrefixValueMenu } from "../prefix-value-menu/prefix-value-menu";
import { ValueMenu } from "../value-menu/value-menu";
import { FormControlContext } from "./form-control-context";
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
     * Associate the label with a native input's id. A native control, a Checkbox, a ValueMenu
     * or a DatePicker that is the only child needs none, unless it has a name of its own.
     */
    htmlFor?: string;
    fullWidth?: boolean;
    /** Display the required-field marker next to the label. */
    required?: boolean;
    /** The caller compares the draft with its last saved value. */
    dirty?: boolean;
    /** Help below the control. It describes the control to assistive technology. */
    hint?: ReactNode;
    /** What is wrong with the value. It takes the place of the hint and marks the control invalid. */
    error?: ReactNode;
  };

type Control = ReactElement<Record<string, unknown>>;

/** The control that a field is about, if it is alone and takes the attributes of an input. */
function onlyInput(children: ReactNode): Control | undefined {
  if (!isValidElement<Record<string, unknown>>(children)) return undefined;
  const { type, props } = children;
  return (type === "input" && props.type !== "hidden") ||
    type === "textarea" ||
    type === "select" ||
    type === Checkbox
    ? children
    : undefined;
}
/** Menus put attributes on the element around their button, so they read a context instead. */
const isMenu = (children: ReactNode) =>
  isValidElement(children) &&
  (children.type === ValueMenu ||
    children.type === DatePicker ||
    children.type === PrefixValueMenu ||
    children.type === IconValueMenu);

/** Inputs with something beside them do the same. */
const isFrame = (children: ReactNode) =>
  isValidElement(children) && children.type === FieldFrame;

const present = (content: ReactNode) =>
  content !== undefined &&
  content !== null &&
  content !== "" &&
  typeof content !== "boolean";

/** Like the label of a native select, which moves the focus and does not open the menu. */
function focusMenu(event: MouseEvent<HTMLLabelElement>) {
  event.preventDefault();
  event.currentTarget.control?.focus();
}

export function FormField({
  label,
  htmlFor,
  fullWidth = false,
  required = false,
  dirty = false,
  hint,
  error,
  className = "",
  style,
  children,
  ...props
}: FormFieldProps) {
  const ownId = useId();
  const [item, rest] = splitItem(props);
  const sized = Object.values(item).some((value) => value !== undefined);
  const placed = new LayoutStyle().item(item);
  const failed = present(error);
  const message = failed ? error : present(hint) ? hint : undefined;
  const messageId = message === undefined ? undefined : `${ownId}message`;

  const input = onlyInput(children);
  const menu = !htmlFor && isMenu(children);
  const framed = isFrame(children);
  const named =
    !!input && !!(input.props["aria-label"] || input.props["aria-labelledby"]);
  const id =
    htmlFor ??
    (input && !named
      ? ((input.props.id as string) ?? ownId)
      : menu || framed
        ? ownId
        : undefined);
  let content = children;
  if (input) {
    const added: Record<string, unknown> = {};
    if (id && !htmlFor) added.id = id;
    if (messageId)
      added["aria-describedby"] = [input.props["aria-describedby"], messageId]
        .filter(Boolean)
        .join(" ");
    if (failed) added["aria-invalid"] = input.props["aria-invalid"] ?? true;
    content = cloneElement(input, added);
  } else if (menu || framed)
    content = (
      <FormControlContext.Provider
        value={{ id: ownId, describedBy: messageId, invalid: failed }}
      >
        {children}
      </FormControlContext.Provider>
    );
  // The message is about all of several controls, or about one that Nox does not know.
  const group = !input && !menu && !framed && messageId !== undefined;
  const labelId = `${ownId}label`;
  const text = required ? (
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
      className={placed.className(
        `${layout.row} ${styles.field} ${sized ? styles.sized : ""} ${className}`,
      )}
      style={placed.style(style)}
      data-full-width={fullWidth || undefined}
      data-dirty={dirty || undefined}
    >
      {id ? (
        <label
          id={group ? labelId : undefined}
          className={layout.term}
          htmlFor={id}
          onClick={menu ? focusMenu : undefined}
        >
          {text}
        </label>
      ) : (
        <span id={group ? labelId : undefined} className={layout.term}>
          {text}
        </span>
      )}
      <div
        data-nox-form-control=""
        className={`${layout.details} ${styles.control}`}
        {...(group && {
          role: "group",
          "aria-labelledby": labelId,
          "aria-describedby": messageId,
        })}
      >
        {content}
      </div>
      {messageId && (
        <div
          id={messageId}
          className={styles.message}
          data-error={failed || undefined}
        >
          {message}
        </div>
      )}
    </div>
  );
}
