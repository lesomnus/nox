import { useEffect, useState } from "react";
import type { Candidate, StudioClient } from "../client";
import { Glyph } from "../icons";
import { Finder, type Finding } from "../palette/finder";
import { getSession, nameOf, setState, useStudio } from "../state/store";
import { forgetField } from "../state/guard";
import { openScreen, recentFiles } from "../state/screens";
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
  onNew,
  onClose: close,
}: {
  open: boolean;
  /** The one that is open now. */
  file?: string;
  client: StudioClient;
  openScreen: (path: string) => Promise<unknown>;
  onNew: () => void;
  onClose: () => void;
}) {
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
      ];
    }
    const found = inOrder(typed, files, recentFiles()).slice(0, SHOWN);
    // Something that is not in the list can still be opened, or the server says why not.
    const path = /[/\\]|\.\w+$/.test(typed);
    if (path && !files.some((f) => f.path === typed))
      found.push({ path: typed });
    return found.map((f) =>
      f.path === typed && !files.includes(f)
        ? { ...item(f), key: "\0typed", label: `Open ${typed}`, detail: "" }
        : item(f),
    );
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
      placeholder="Name or path"
      empty={listing ? "No file matches." : "Looking for files…"}
      hint={problem ? { text: problem, problem: true } : { text }}
      find={find}
      onEdit={() => setProblem(undefined)}
      onClose={close}
    />
  );
}
