import { useEffect, useState } from "react";
import type { Candidate } from "../client";
import { Glyph } from "../icons";
import { Finder, type Finding } from "../palette/finder";
import {
  getSession,
  nameOf,
  openScreen,
  recentFiles,
  setState,
  useStudio,
} from "../state/store";
import { matching } from "./match";

/** More rows help nobody, and take long to draw. */
const SHOWN = 100;
type Listing = { files: Candidate[]; truncated: boolean };

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Find a TSX file of the workspace by parts of its path, and open it. */
export function OpenDialog() {
  const open = useStudio((s) => s.dialog === "open");
  const file = useStudio((s) => s.model.file);
  const [listing, setListing] = useState<Listing>();
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState<string>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    setProblem(undefined);
    // The files of the last time are there at once, and are most likely still right.
    getSession()
      .client.call("workspace.list", {})
      .then((next) => active && setListing(next))
      .catch((e: Error) => active && setProblem(e.message));
    return () => void (active = false);
  }, [open]);

  const close = () => setState({ dialog: undefined });
  async function go(path: string) {
    if (opening) return;
    if (path === file) return close();
    setProblem(undefined);
    setOpening(path);
    try {
      // The page reloads with the new screen.
      if ((await openScreen(path)) === file) close();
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
    run: () => setState({ dialog: "new" }),
  };
  const find = (query: string): Finding[] => {
    const found = findFiles(query);
    // Last, so that Enter opens what somebody looked for.
    return query.trim() && !/new|screen|create/i.test(query)
      ? found
      : [...found, { ...create, group: "Create" }];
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
    const usable = (f: Candidate) => !f.problem;
    if (!typed) {
      // Some may be gone since, and hidden ones are not in the list.
      const recent = recentFiles()
        .filter((path) => path !== file)
        .map((path) => files.find((f) => f.path === path) ?? { path });
      const rest = matching("", files).filter(
        (f) => !recent.some((r) => r.path === f.path),
      );
      return [
        ...recent.map((f) => item(f, "Recent files")),
        ...[...rest.filter(usable), ...rest.filter((f) => !usable(f))]
          .slice(0, SHOWN)
          .map((f) => item(f, "All files")),
      ];
    }
    const matches = matching(typed, files);
    const found = [
      ...matches.filter(usable),
      ...matches.filter((f) => !usable(f)),
    ].slice(0, SHOWN);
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
