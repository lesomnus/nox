import { useState } from "react";
import { Button } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { load, save } from "../state/persist";
import { closePage, openScreen, usePages } from "../state/screens";
import { nameOf, notify, setState, useStudio } from "../state/store";
import { Layers } from "./layers";
import "./pages.css";

const labelOf = (path: string) => nameOf(path).replace(/\.tsx$/, "");

/** The screens somebody works on, each one click away. */
function Pages() {
  const file = useStudio((s) => s.model.file);
  const pages = usePages();
  const [open, setOpen] = useState(
    () => load<{ open: boolean }>("pagesOpen").open ?? true,
  );
  const [going, setGoing] = useState<string>();
  const toggle = () => {
    save("pagesOpen", { open: !open });
    setOpen(!open);
  };
  async function go(path: string) {
    if (path === file || going) return;
    setGoing(path);
    try {
      await openScreen(path);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setGoing(undefined);
    }
  }
  const twice = (path: string) =>
    pages.filter((p) => labelOf(p) === labelOf(path)).length > 1;
  return (
    <section className="pages" aria-label="Screens">
      <header>
        <button
          type="button"
          data-nox-focus-ring=""
          aria-expanded={open}
          onClick={toggle}
        >
          <Glyph name="chevron" size={12} />
          Screens
          {!open && <small>{labelOf(file)}</small>}
        </button>
        <Button
          type="button"
          className="icon-button"
          aria-label="Open file"
          title="Open file"
          onClick={() => setState({ dialog: "open" })}
        >
          <Glyph name="search" size={13} />
        </Button>
        <Button
          type="button"
          className="icon-button"
          aria-label="New screen"
          title="New screen"
          onClick={() => setState({ dialog: "new" })}
        >
          <AddIcon size={13} />
        </Button>
      </header>
      {open && (
        <ul aria-label="Open screens">
          {pages.map((path) => (
            <li key={path} data-current={path === file || undefined}>
              <button
                type="button"
                data-nox-focus-ring=""
                aria-current={path === file ? "page" : undefined}
                aria-busy={path === going || undefined}
                title={path}
                onClick={() => void go(path)}
              >
                <span>{labelOf(path)}</span>
                {twice(path) && <small>{path.split("/").at(-2)}</small>}
              </button>
              {path !== file && (
                <Button
                  type="button"
                  className="icon-button"
                  aria-label={`Take ${labelOf(path)} off the list`}
                  title="Take it off the list. The file stays."
                  onClick={() => closePage(path)}
                >
                  <CloseIcon size={11} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The screens, and the layers of the one that is open. */
export function ScreensAndLayers() {
  // What the tree remembers is about one screen.
  const file = useStudio((s) => s.model.file);
  return (
    <div className="pages-layers">
      <Pages />
      <Layers key={file} />
    </div>
  );
}
