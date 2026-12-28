import { useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { Button, ThemeProvider } from "@lesomnus/nox";
import type { Candidate, StudioClient } from "../client";
import { boot } from "../client/boot";
import { openPath, type Opened } from "../client/browser";
import { aboutUnopened, type Unopened } from "../client/unopened";
import { Glyph } from "../icons";
import { inOrder } from "./match";
import { NewScreenForm } from "./new-screen";
import { FileFinder } from "./open-dialog";
import { mod } from "../state/actions";
import "./start-page.css";

/** More rows help nobody. The search finds the others. */
const SHOWN = 60;
/** Files come and go outside of Studio, and nothing tells about those that nobody opened. */
const LOOK_MS = 3000;

/** Shows the page until somebody has chosen a file that opens. */
export const chooseScreen = (
  root: Root,
  client: StudioClient,
  problem?: Unopened,
) =>
  new Promise<Opened>((resolve) => {
    root.render(
      <ThemeProvider defaultPreference="system">
        <StartPage client={client} problem={problem} onOpened={resolve} />
      </ThemeProvider>,
    );
    boot?.started();
  });

const nameOf = (path: string) => path.split("/").at(-1)!;
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Studio without a screen: what one is, the files that could be one, and a way to make one. */
function StartPage({
  client,
  problem,
  onOpened,
}: {
  client: StudioClient;
  problem?: Unopened;
  onOpened: (opened: Opened) => void;
}) {
  const [files, setFiles] = useState<Candidate[]>();
  const [away, setAway] = useState(false);
  const [dialog, setDialog] = useState<"open" | "new">();
  const [refused, setRefused] = useState(
    () => problem && aboutUnopened(problem),
  );
  const [opening, setOpening] = useState<string>();
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      clearTimeout(timer);
      const listing = await client
        .call("workspace.list", {})
        .catch(() => undefined);
      if (!active) return;
      setAway(!listing);
      if (listing) setFiles(listing.files);
      clearTimeout(timer);
      timer = setTimeout(look, LOOK_MS);
    };
    void look();
    addEventListener("focus", look);
    return () => {
      active = false;
      clearTimeout(timer);
      removeEventListener("focus", look);
    };
  }, [client]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const opens =
        (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "o";
      if (!opens) return;
      // Else the browser asks for a file.
      e.preventDefault();
      setDialog("open");
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);

  const open = async (path: string) => onOpened(await openPath(path));
  async function choose(path: string) {
    if (opening) return;
    setOpening(path);
    try {
      await open(path);
    } catch (e) {
      setRefused({
        title: `${nameOf(path)} was not opened`,
        text: e instanceof Error ? e.message : String(e),
      });
      setOpening(undefined);
    }
  }
  const sorted = inOrder("", files ?? []);
  const usable = sorted.some((f) => !f.problem);
  // A new screen goes beside the code of the app.
  const near = sorted.find((f) => f.path.startsWith("src/")) ?? sorted[0];
  return (
    <div className="studio start-page">
      <header>
        <strong>Nox Studio</strong>
        <Button type="button" onClick={() => setDialog("open")}>
          <Glyph name="search" size={14} />
          Open file…
        </Button>
        <Button type="button" onClick={() => setDialog("new")}>
          <Glyph name="add" size={14} />
          New screen…
        </Button>
      </header>
      <main>
        <h1>{usable ? "Choose a screen" : "There is no screen yet"}</h1>
        {away && (
          <p role="alert" className="start-problem">
            The edit server does not answer. This page goes on by itself once it
            does.
          </p>
        )}
        {refused && (
          <div role="alert" className="start-problem">
            <strong>{refused.title}</strong>
            <p>{refused.text}</p>
          </div>
        )}
        <p>
          A screen is a TSX file that exports a React component, such as{" "}
          <code>export default function Orders()</code>. Studio shows it on a
          canvas and saves what you change there in the file.
        </p>
        <div className="start-ways">
          <Button
            type="button"
            variant="solid"
            onClick={() => setDialog("new")}
          >
            New screen
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDialog("open")}
          >
            Open file… <kbd>{mod}+O</kbd>
          </Button>
        </div>
        <section aria-label="Files">
          <h2>TSX files in this project</h2>
          {files && !files.length && <p>There are none.</p>}
          <ul>
            {sorted.slice(0, SHOWN).map(({ path, problem }) => (
              <li key={path}>
                <button
                  type="button"
                  data-nox-focus-ring=""
                  disabled={!!problem}
                  aria-busy={path === opening || undefined}
                  title={path}
                  onClick={() => void choose(path)}
                >
                  <Glyph name={problem ? "alert" : "frame"} size={14} />
                  <span>{nameOf(path)}</span>
                  <small>{problem ?? folderOf(path)}</small>
                </button>
              </li>
            ))}
          </ul>
          {sorted.length > SHOWN && (
            <p>{sorted.length - SHOWN} more. Open file finds them.</p>
          )}
        </section>
      </main>
      <FileFinder
        open={dialog === "open"}
        client={client}
        openScreen={open}
        onNew={() => setDialog("new")}
        onClose={() => setDialog(undefined)}
      />
      <NewScreenForm
        open={dialog === "new"}
        client={client}
        near={() => ({ file: near?.path ?? "", source: "" })}
        openScreen={open}
        onClose={() => setDialog(undefined)}
      />
    </div>
  );
}
