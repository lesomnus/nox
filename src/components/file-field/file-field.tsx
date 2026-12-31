import {
  useEffect,
  useLayoutEffect,
  useState,
  type DragEvent,
  type InputHTMLAttributes,
  type Ref,
} from "react";
import { XIcon } from "../../icons";
import { useMergedRef } from "../../primitives/use-below";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import {
  FieldFrame,
  splitInput,
  type FieldPart,
} from "../field-frame/field-frame";
import { FormField } from "../form/form";
import { filled } from "../tone/tone";
import styles from "./file-field.module.css";

export type FileFieldProps = FieldPart &
  Pick<
    InputHTMLAttributes<HTMLInputElement>,
    "name" | "form" | "disabled" | "autoFocus" | "accept" | "capture"
  > & {
    /** More than one file. */
    multiple?: boolean;
    /** Every choice as an array, which is empty after somebody takes the file back. */
    onFilesChange?: (files: File[]) => void;
    /** What the app has chosen instead. An empty array clears the field. */
    files?: readonly File[];
    /** A larger area that says that a file can be dropped on it, which works without it as well. */
    dropArea?: boolean;
    /** The text of the button. */
    chooseLabel?: string;
    /** The input itself, such as for the focus. The other attributes are those of the field. */
    controlRef?: Ref<HTMLInputElement>;
  };

/** The same rule as for the dialog of the browser, which a drop does not go through. */
export function accepts(accept: string | undefined, file: File) {
  const kinds = (accept ?? "")
    .split(",")
    .map((kind) => kind.trim().toLowerCase())
    .filter(Boolean);
  const type = file.type.toLowerCase();
  return (
    kinds.length === 0 ||
    kinds.some((kind) =>
      kind.startsWith(".")
        ? file.name.toLowerCase().endsWith(kind)
        : kind.endsWith("/*")
          ? type.startsWith(kind.slice(0, -1))
          : type === kind,
    )
  );
}

const same = (a: readonly File[], b: readonly File[]) =>
  a.length === b.length && a.every((file, index) => file === b[index]);

function put(input: HTMLInputElement, files: readonly File[]) {
  const data = new DataTransfer();
  for (const file of files) data.items.add(file);
  input.files = data.files;
}

/** Files to send, with their names. The browser opens its own dialog. */
export function FileField({
  accept,
  capture,
  multiple = false,
  onFilesChange,
  files,
  dropArea = false,
  chooseLabel,
  controlRef,
  error,
  ...props
}: FileFieldProps) {
  const { t } = useUI();
  const [element, attach] = useMergedRef(controlRef);
  const [own, setOwn] = useState<readonly File[]>([]);
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState(false);
  const chosen = files ?? own;
  const [input, field] = splitInput(props);

  function change(next: File[]) {
    setRefused(false);
    setOwn(next);
    onFilesChange?.(next);
  }
  // What a form sends, and what `required` asks for, is in the input.
  useLayoutEffect(() => {
    const node = element.current;
    if (files && node && !same(files, [...(node.files ?? [])]))
      put(node, files);
  }, [files, element]);
  useEffect(() => {
    const form = element.current?.form;
    // The input is empty only after the event, and a microtask is still a part of it.
    const reset = () =>
      setTimeout(() => {
        if (element.current?.files?.length === 0) change([]);
      });
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  });

  function drag(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (input.disabled) event.dataTransfer.dropEffect = "none";
    else setOver(true);
  }
  function drop(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setOver(false);
    const node = element.current;
    if (input.disabled || !node) return;
    const fitting = [...event.dataTransfer.files]
      .filter((file) => accepts(accept, file))
      .slice(0, multiple ? undefined : 1);
    if (fitting.length === 0) return setRefused(true);
    put(node, fitting);
    change(fitting);
  }

  return (
    <FormField
      {...field}
      error={
        filled(error)
          ? error
          : refused && (
              <span role="alert">
                {t("This kind of file is not accepted.")}
              </span>
            )
      }
    >
      <FieldFrame
        className={styles.frame}
        data-drop-area={dropArea || undefined}
        data-over={over || undefined}
        onDragEnter={drag}
        onDragOver={drag}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        input={{
          ...input,
          ref: attach,
          type: "file",
          accept,
          capture,
          multiple,
          title: "",
          onChange: (event) => change([...(event.currentTarget.files ?? [])]),
        }}
        // The input lies above this, takes the press, and says the names of the files itself.
        start={
          <span className={styles.shown} aria-hidden="true">
            <span className={styles.choose}>
              {chooseLabel ?? t(multiple ? "Choose files" : "Choose file")}
            </span>
            {chosen.length === 0 ? (
              <span className={styles.none}>
                {t(
                  dropArea
                    ? multiple
                      ? "or drop them here"
                      : "or drop it here"
                    : "No file chosen",
                )}
              </span>
            ) : (
              <span className={styles.names}>
                {chosen.length > 3
                  ? t("{count} selected", { count: chosen.length })
                  : chosen.map((file, index) => (
                      <span key={index} title={file.name}>
                        {file.name}
                      </span>
                    ))}
              </span>
            )}
          </span>
        }
        end={
          chosen.length > 0 &&
          !input.disabled && (
            <Button
              variant="toolbar"
              iconOnly
              className={styles.clear}
              aria-label={t("Clear {label}", { label: field.label })}
              onClick={() => {
                const node = element.current;
                if (node) node.value = "";
                change([]);
                node?.focus();
              }}
            >
              <XIcon size={14} />
            </Button>
          )
        }
      />
    </FormField>
  );
}
