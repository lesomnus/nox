import { useEffect, useRef } from "react";
import type { Layer } from "../../../../tooling/catalog";
import { aiTasks, isActive } from "../client";
import { working } from "../client/state";
import { revealWhenShown } from "../canvas/view";
import { layerChanges } from "../state/compare";
import { nodesOfMark, useMarked } from "../state/marks";
import { useStudio } from "../state/store";
import { isMine, useServer } from "./task-card";

type Seen = { task: string; place: string; layers: readonly Layer[] };

/** Brings the layer into view that a request changed, if it was a single one. */
export function FollowChange() {
  const server = useServer();
  const task = server && aiTasks(server).find((t) => isActive(t) && isMine(t));
  const marked = useMarked();
  const model = useStudio((s) => s.model);
  const component = useStudio((s) => s.component);
  const design = useStudio((s) => s.mode === "design");
  /** The task that the agent works on, until what it did is shown. */
  const works = useRef<string>(undefined);
  /** What an earlier request in the same draft left. */
  const before = useRef<Seen>(undefined);
  useEffect(() => {
    if (!server || !task) return void (works.current = undefined);
    if (task.state !== "submitted") return void (works.current = task.id);
    const place = `${model.file}#${component ?? ""}`;
    const seen = { task: task.id, place, layers: model.layers };
    if (works.current === task.id) {
      const open = Object.values(server.documents).find(
        (d) => d.path === model.file,
      );
      // The canvas can be a step behind.
      if (open && working(server, open.id)?.revision !== model.revision) return;
      works.current = undefined;
      const old = before.current;
      const changes =
        old?.task === task.id && old.place === place
          ? layerChanges(old.layers, model.layers)
          : marked;
      const nodes = new Set(
        changes.flatMap((c) =>
          c.kind === "removed" ? [] : nodesOfMark(c).slice(0, 1),
        ),
      );
      if (design && nodes.size === 1) revealWhenShown([...nodes][0], true);
    }
    before.current = seen;
  }, [server, task, marked, model, component, design]);
  return null;
}
