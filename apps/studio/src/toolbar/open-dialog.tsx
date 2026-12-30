import { useEffect, useState } from "react";
import type { Candidate, StudioClient } from "../client";
import { Glyph } from "../icons";
import { Finder, type Finding } from "../palette/finder";
import { getSession, nameOf, setState, useStudio } from "../state/store";
import { forgetField } from "../state/guard";
import { exampleOf, isAddressHere } from "../client/place";
import { routeFor, useRoutes } from "../state/routes";
import { goToPlace, openScreen, recentFiles } from "../state/screens";
import { inOrder } from "./match";

/** More rows help nobody, and take long to draw. */
const SHOWN = 100;
type Listing = { files: Candidate[]; truncated: boolean };

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Find a TSX file of the workspace by parts of its path, and open it. */
export function OpenDialog() {
  const open = useStudio((s) => s.dialog === "open");
  const file = useStudio((s) => s.model.file);
  return (
    <FileFinder
      open={open}
      file={file}
      client={getSession().client}
      openScreen={openScreen}
      openPlace={goToPlace}
      onNew={() => setState({ dialog: "new" })}
      onClose={() => setState({ dialog: undefined })}
    />
  );
}

/** The same without an open screen. */
export function FileFinder({
  open,
  file,
  client,
  openScreen,
  openPlace,
  onNew,
  onClose: close,
}: {
  open: boolean;
  /** The one that is open now. */
  file?: string;
  client: StudioClient;
  openScreen: (path: string) => Promise<unknown>;
  /** Opens a page of the app at an address. */
  openPlace?: (path: string, address: string) => Promise<unknown>;
  onNew: () => void;
  onClose: () => void;
}) {
  const routes = useRoutes(open && !!openPlace) ?? [];
  const [listing, setListing] = useState<Listing>();
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState<string>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    setProblem(undefined);
    // The files of the last time are there at once, and are most likely still right.
    client
      .call("workspace.list", {})
      .then((next) => active && setListing(next))
      .catch((e: Error) => active && setProblem(e.message));
    return () => void (active = false);
  }, [open, client]);

  async function go(path: string) {
    if (opening) return;
    if (path === file) return close();
    setProblem(undefined);
    setOpening(path);
    try {
      await openScreen(path);
      close();
      // The name was typed for this screen.
      forgetField();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(undefined);
    }
  }

  const { files = [], truncated = false } = listing ?? {};
  const create: Finding = {
    key: "\0new",
    label: "New screen…",
    icon: <Glyph name="add" size={14} />,
    detail: "Start from a template",
    pinned: true,
    run: onNew,
  };
  const find = (query: string): Finding[] => {
    const found = findFiles(query);
    // It stays in sight above a long list, but Enter opens what somebody looked for.
    return query.trim() && !/new|screen|create/i.test(query)
      ? found
      : [create, ...found];
  };
  function findFiles(query: string): Finding[] {
    const typed = query.trim();
    const page = (path: string, address: string, file: string): Finding => ({
      key: `\0${path}`,
      label: address,
      icon: <Glyph name="LinkButton" size={14} />,
      detail: file,
      group: "Pages of the app",
      run: () => {
        close();
        return openPlace!(file, address);
      },
    });
    const pages = routes.filter((r) => !r.guessed);
    // As in the address bar of a browser.
    const there = isAddressHere(typed) && routeFor(pages, typed);
    if (there) return [page(there.path, typed, there.file)];
    const matching = pages
      .filter((r) => !typed || r.path.includes(typed.toLowerCase()))
      .slice(0, SHOWN)
      .map((r) => ({
        ...page(r.path, exampleOf(r.path), r.file),
        label: r.path,
      }));
    const item = (f: Candidate, group?: string): Finding => ({
      key: f.path,
      label: nameOf(f.path),
      icon: <Glyph name={f.problem ? "alert" : "frame"} size={14} />,
      detail: f.path === file ? "Open now" : (f.problem ?? folderOf(f.path)),
      group,
      problem: f.problem,
      run: () => go(f.path),
    });
    if (!typed) {
      // Some may be gone since, and hidden ones are not in the list.
      const recent = recentFiles()
        .filter((path) => path !== file)
        .map((path) => files.find((f) => f.path === path) ?? { path });
      const rest = inOrder("", files).filter(
        (f) => !recent.some((r) => r.path === f.path),
      );
      return [
        ...recent.map((f) => item(f, "Recent files")),
        ...rest
          .slice(0, SHOWN)
          .map((f) =>
            item(f, f.screen && !f.problem ? "Screens" : "Other files"),
          ),
        ...matching,
      ];
    }
    const found = inOrder(typed, files, recentFiles()).slice(0, SHOWN);
    // Something that is not in the list can still be opened, or the server says why not.
    const path = /[/\\]|\.\w+$/.test(typed);
    if (path && !files.some((f) => f.path === typed))
      found.push({ path: typed });
    return [
      ...found.map((f) =>
        f.path === typed && !files.includes(f)
          ? { ...item(f), key: "\0typed", label: `Open ${typed}`, detail: "" }
          : item(f),
      ),
      ...matching,
    ];
  }
  const text = opening
    ? `Opening ${nameOf(opening)}…`
    : !listing
      ? "Looking for files…"
      : `${files.length}${truncated ? " or more" : ""} TSX files in this workspace. Ignored files are left out; type their path.`;
  return (
    <Finder
      open={open}
      stay
      title="Open file"
      label="Find a file"
      list="Files"
      placeholder={routes.length ? "Name, path or address" : "Name or path"}
      empty={listing ? "No file matches." : "Looking for files…"}
      hint={problem ? { text: problem, problem: true } : { text }}
      find={find}
      onEdit={() => setProblem(undefined)}
      onClose={close}
    />
  );
}
