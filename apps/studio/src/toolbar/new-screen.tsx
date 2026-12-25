import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { Glyph } from "../icons";
import { componentIn, sourceOf, templates } from "../palette/templates";
import {
  getSession,
  getState,
  openScreen,
  setState,
  useStudio,
} from "../state/store";
import "./new-screen.css";

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");
/** The edit server has the last word. This one can tell while somebody types. */
function problemWith(name: string, folder: string, files: readonly string[]) {
  const file = name.replace(/\.tsx$/i, "");
  if (!file) return undefined;
  if (!/^[A-Za-z0-9][\w.-]*$/.test(file))
    return "Use letters, digits, “-” and “_”, and start with a letter or a digit.";
  if (files.includes([...(folder ? [folder] : []), `${file}.tsx`].join("/")))
    return `${file}.tsx exists already in this folder.`;
}

/** Creates a TSX file from a template and opens it. */
/** The way the formatter of the app writes it, or as it is. */
async function formatted(path: string, source: string): Promise<string> {
  try {
    const response = await fetch("/__nox/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, source }),
    });
    return response.ok ? (await response.json()).source : source;
  } catch {
    return source;
  }
}

export function NewScreenDialog() {
  const open = useStudio((s) => s.dialog === "new");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [template, setTemplate] = useState(templates[0].id);
  const [files, setFiles] = useState<string[]>([]);
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    let active = true;
    setName("");
    setFolder(folderOf(getState().model.file));
    setTemplate(templates[0].id);
    setRefused(undefined);
    getSession()
      .client.call("workspace.list", {})
      .then((next) => active && setFiles(next.files.map((f) => f.path)))
      .catch(() => {});
    return () => void (active = false);
  }, [open]);

  const close = () => setState({ dialog: undefined });
  const place = folder.trim().replace(/^\.?\/+|\/+$/g, "");
  const problem = problemWith(name.trim(), place, files) ?? refused;
  const folders = [...new Set(files.map(folderOf))].filter(Boolean);
  async function create(event: FormEvent) {
    event.preventDefault();
    const file = name.trim().replace(/\.tsx$/i, "");
    if (busy || problemWith(file, place, files)) return;
    if (!file) return input.current?.focus();
    setBusy(true);
    setRefused(undefined);
    const { jsx } = templates.find((t) => t.id === template)!;
    const path = [...(place ? [place] : []), `${file}.tsx`].join("/");
    try {
      await getSession().client.call("document.create", {
        path,
        source: await formatted(
          path,
          sourceOf(jsx, componentIn(file), getState().source),
        ),
      });
      // The page reloads with the new screen.
      await openScreen(path);
      close();
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      initialFocus={input}
      className="new-screen"
    >
      <form onSubmit={create}>
        <DialogHeader>
          <DialogTitle>New screen</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <label>
            <span>Name</span>
            <span className="new-screen-name">
              <input
                ref={input}
                aria-label="Name"
                aria-invalid={!!problem || undefined}
                aria-describedby={problem && `${id}-problem`}
                autoComplete="off"
                spellCheck={false}
                placeholder="order-list"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setRefused(undefined);
                }}
              />
              <small>.tsx</small>
            </span>
          </label>
          <label>
            <span>Folder</span>
            <input
              list={`${id}-folders`}
              autoComplete="off"
              spellCheck={false}
              placeholder="The project folder"
              value={folder}
              onChange={(e) => {
                setFolder(e.target.value);
                setRefused(undefined);
              }}
            />
            <datalist id={`${id}-folders`}>
              {folders.map((path) => (
                <option key={path} value={path} />
              ))}
            </datalist>
          </label>
          {problem && (
            <p id={`${id}-problem`} role="alert" className="new-screen-problem">
              {problem}
            </p>
          )}
          <fieldset>
            <legend>Start with</legend>
            {templates.map(({ id: value, label, description, glyph }) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-template`}
                  aria-label={label}
                  checked={template === value}
                  onChange={() => setTemplate(value)}
                />
                <Glyph name={glyph} size={18} />
                <strong>{label}</strong>
                <small>{description}</small>
              </label>
            ))}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="solid" disabled={busy}>
            Create screen
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
