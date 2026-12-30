import { useEffect, useRef, useState } from "react";
import { Button } from "@lesomnus/nox";
import { AddIcon, CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { load, save } from "../state/persist";
import { watchFiles } from "../state/files";
import {
  checkPages,
  closePage,
  goToScreen,
  leaveComponent,
  useGone,
  usePages,
} from "../state/screens";
import {
  isInside,
  nameOf,
  placeNow,
  setState,
  useStudio,
} from "../state/store";
import { Layers } from "./layers";
import "./pages.css";

const labelOf = (path: string) => nameOf(path).replace(/\.tsx$/, "");

/** The screens somebody works on, each one click away. */
function Pages() {
  // An open component is a part of the screen that led there.
  const file = useStudio((s) => s.trail[0]?.file ?? s.model.file);
  const inside = useStudio(isInside);
  const pages = usePages();
  const [open, setOpen] = useState(
    () => load<{ open: boolean }>("pagesOpen").open ?? true,
  );
  const [going, setGoing] = useState<string>();
  const gone = useGone();
  const list = useRef<HTMLUListElement>(null);
  /** The one that Tab goes to. The arrow keys move it. */
  const [at, setAt] = useState(file);
  useEffect(() => watchFiles(() => void checkPages().catch(() => {})), []);
  useEffect(() => {
    setAt(file);
    if (open)
      list.current
        ?.querySelector("[data-current]")
        ?.scrollIntoView({ block: "nearest" });
  }, [file, open]);
  const toggle = () => {
    save("pagesOpen", { open: !open });
    setOpen(!open);
  };
  async function go(path: string) {
    if ((path === file && !inside) || going) return;
    setGoing(path);
    await (path === file ? leaveComponent(0) : goToScreen(path));
    setGoing(undefined);
  }
  const stop = pages.includes(at) ? at : pages.includes(file) ? file : pages[0];
  const focus = (path: string | undefined) => {
    if (!path) return;
    setAt(path);
    const buttons = list.current?.querySelectorAll<HTMLElement>("[data-page]");
    buttons?.[pages.indexOf(path)]?.focus();
  };
  function take(path: string) {
    const index = pages.indexOf(path);
    focus(pages[index + 1] ?? pages[index - 1]);
    closePage(path);
  }
  function move(e: React.KeyboardEvent, path: string) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const index = pages.indexOf(path);
    const to = {
      ArrowDown: Math.min(index + 1, pages.length - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: pages.length - 1,
    }[e.key];
    const removes = e.key === "Delete" || e.key === "Backspace";
    if (to === undefined && !removes) return;
    // These keys are about the list and not about the selected layers.
    e.preventDefault();
    e.stopPropagation();
    if (to !== undefined) focus(pages[to]);
    else if (path !== file) take(path);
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
        <ul aria-label="Open screens" ref={list}>
          {pages.map((path) => (
            <li key={path} data-current={path === file || undefined}>
              <button
                type="button"
                data-nox-focus-ring=""
                data-page=""
                data-gone={gone.includes(path) || undefined}
                tabIndex={path === stop ? 0 : -1}
                onFocus={() => setAt(path)}
                onKeyDown={(e) => move(e, path)}
                aria-current={path === file ? "page" : undefined}
                aria-busy={path === going || undefined}
                title={path}
                onClick={() => void go(path)}
              >
                <span>{labelOf(path)}</span>
                {gone.includes(path) && <small>deleted</small>}
                {twice(path) && <small>{path.split("/").at(-2)}</small>}
              </button>
              {path !== file && (
                <Button
                  type="button"
                  className="icon-button"
                  // The Delete key does the same.
                  tabIndex={-1}
                  aria-label={`Take ${labelOf(path)} off the list`}
                  title="Take it off the list (Delete). The file stays."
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
  const place = useStudio(placeNow);
  return (
    <div className="pages-layers">
      <Pages />
      <Layers key={place} />
    </div>
  );
}
