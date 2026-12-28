import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import type { StudioClient } from "../client";
import { Glyph } from "../icons";
import {
  componentIn,
  fileNameFor,
  sourceOf,
  templatesFor,
} from "../palette/templates";
import { useApp } from "../state/app";
import {
  getSession,
  getState,
  select,
  setState,
  useStudio,
} from "../state/store";
import { forgetField } from "../state/guard";
import { openScreen } from "../state/screens";
import "./new-screen.css";

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");
/** The edit server has the last word. This one can tell while somebody types. */
function problemWith(
  name: string,
  file: string,
  folder: string,
  files: readonly string[],
) {
  if (!name) return undefined;
  if (!file) return "Use at least one letter from A to Z or a digit.";
  if (files.includes([...(folder ? [folder] : []), `${file}.tsx`].join("/")))
    return `${file}.tsx exists already in this folder.`;
}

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

/** Creates a TSX file from a template and opens it. */
export function NewScreenDialog() {
  const open = useStudio((s) => s.dialog === "new");
  return (
    <NewScreenForm
      open={open}
      client={getSession().client}
      near={() => {
        const { model, source } = getState();
        return { file: model.file, source };
      }}
      openScreen={async (path) => {
        await openScreen(path);
        // What is added next goes into it.
        const [root] = getState().model.layers;
        if (getState().model.file === path && root) select(root.id);
      }}
      onClose={() => setState({ dialog: undefined })}
    />
  );
}

/** The same without an open screen. */
export function NewScreenForm({
  open,
  client,
  near,
  openScreen,
  onClose: close,
}: {
  open: boolean;
  client: StudioClient;
  /** A file whose folder and style the new one gets. */
  near: () => { file: string; source: string };
  openScreen: (path: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const templates = templatesFor(!useApp().withoutNox);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [template, setTemplate] = useState("blank");
  const [files, setFiles] = useState<string[]>([]);
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    let active = true;
    setName("");
    setFolder(folderOf(near().file));
    setTemplate("blank");
    setRefused(undefined);
    client
      .call("workspace.list", {})
      .then((next) => active && setFiles(next.files.map((f) => f.path)))
      .catch(() => {});
    return () => void (active = false);
    // `near` counts at the moment that this opens.
  }, [open, client]);

  const place = folder.trim().replace(/^\.?\/+|\/+$/g, "");
  const file = fileNameFor(name);
  const wrongName = problemWith(name.trim(), file, place, files);
  const wrongPlace = /(^|\/)\.{1,2}(\/|$)|[\\:*?"<>|]/.test(place)
    ? "Use a folder inside of the project, such as src/screens."
    : undefined;
  const folders = [...new Set(files.map(folderOf))].filter(Boolean);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!file) return input.current?.focus();
    if (busy || wrongName || wrongPlace) return;
    setBusy(true);
    setRefused(undefined);
    const { jsx } = templates.find((t) => t.id === template)!;
    const path = [...(place ? [place] : []), `${file}.tsx`].join("/");
    try {
      await client.call("document.create", {
        path,
        source: await formatted(
          path,
          sourceOf(jsx, componentIn(file), near().source),
        ),
      });
      await openScreen(path);
      close();
      // The name was typed for this screen.
      forgetField();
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
                aria-invalid={!!wrongName || undefined}
                aria-describedby={`${id}-name`}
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
          <p
            id={`${id}-name`}
            role={wrongName ? "alert" : undefined}
            className={wrongName ? "new-screen-problem" : "new-screen-hint"}
          >
            {wrongName ??
              (file && file !== name.trim().replace(/\.tsx$/i, "")
                ? `The file will be ${file}.tsx.`
                : "")}
          </p>
          <label>
            <span>Folder</span>
            <input
              list={`${id}-folders`}
              aria-invalid={!!wrongPlace || undefined}
              aria-describedby={wrongPlace && `${id}-folder`}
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
          {wrongPlace && (
            <p id={`${id}-folder`} role="alert" className="new-screen-problem">
              {wrongPlace}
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
        {refused && (
          <p role="alert" className="new-screen-problem">
            {refused}
          </p>
        )}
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
