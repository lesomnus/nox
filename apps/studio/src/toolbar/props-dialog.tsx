import { useEffect, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { appInfo } from "../state/app";
import { savePreviewProps } from "../state/preview-props";
import { nameOf, setState, useStudio } from "../state/store";

/** The object that the text describes, or why it does not. */
function parse(text: string): Record<string, unknown> | string {
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value
      : 'Write an object, such as { "name": "Lin" }.';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** What the canvas passes to the screen. The app and its files do not hear of it. */
export function PropsDialog() {
  const open = useStudio((s) => s.dialog === "props");
  const file = useStudio((s) => s.model.file);
  const saved = useStudio((s) => s.previewProps[s.model.file]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  const wanted = appInfo().screenProps?.[file] ?? [];
  useEffect(() => {
    if (!open) return;
    setProblem(undefined);
    // Something to fill in, rather than an empty field.
    const needed = wanted.filter((p) => !p.optional);
    const start =
      saved ?? Object.fromEntries(needed.map(({ name }) => [name, null]));
    setText(
      Object.keys(start).length ? JSON.stringify(start, null, 2) : "{\n  \n}",
    );
  }, [open]);
  const close = () => setState({ dialog: undefined });
  async function save(props: Record<string, unknown>) {
    try {
      await savePreviewProps(file, props);
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }
  const submit = () => {
    const props = parse(text);
    if (typeof props === "string") setProblem(props);
    else void save(props);
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      initialFocus={field}
      className="props-dialog"
    >
      <DialogHeader>
        <DialogTitle>Preview props</DialogTitle>
        <DialogDescription>
          What the canvas passes to {nameOf(file)}, as JSON. It stays on this
          machine and never gets into the file. Functions and other values that
          JSON does not have belong in the setup module.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {wanted.length > 0 && (
          <ul aria-label="Properties of the screen">
            {wanted.map(({ name, type, optional }) => (
              <li key={name}>
                <code>
                  {name}
                  {optional ? "?" : ""}: {type}
                </code>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={field}
          aria-label="Props as JSON"
          aria-invalid={!!problem || undefined}
          spellCheck={false}
          rows={10}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
          }}
        />
        {problem && <p role="alert">{problem}</p>}
      </DialogBody>
      <DialogFooter>
        {saved && (
          <Button type="button" onClick={() => void save({})}>
            Remove
          </Button>
        )}
        <Button type="button" onClick={close}>
          Cancel
        </Button>
        <Button type="button" variant="solid" onClick={submit}>
          Apply
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
