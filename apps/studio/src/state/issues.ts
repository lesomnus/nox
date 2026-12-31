import type { Model } from "../../../../tooling/catalog";
import type { EditState } from "../client";
import { lintSource, type Issue } from "./lint";
import { intendedStates } from "./shared-states";
import { useStudio, type StudioState } from "./store";

let last:
  | {
      source: string;
      model: Model;
      shared: readonly string[];
      issues: Issue[];
    }
  | undefined;
/** Checked once per version, however many views show the result. */
function issuesOf({ source, model }: StudioState) {
  const shared = intendedStates(model.file);
  if (last?.source !== source || last.model !== model || last.shared !== shared)
    last = {
      source,
      model,
      shared,
      issues: [
        ...(model.problems ?? []).map(({ message, line, layer }) => ({
          message,
          line,
          layer,
          ...(layer && {
            fix: {
              label: "Fix",
              summary: "Fix an ID",
              commands: [{ type: "renumber" as const, id: layer }],
            },
          }),
        })),
        ...lintSource(source, model.layers, shared),
      ],
    };
  return last.issues;
}
export const useIssues = () => useStudio(issuesOf);

type Problems = EditState["diagnostics"];
const none: Problems = [];
const told = new WeakMap<Problems, Problems>();
/**
 * Every window tells what it ran into, which is mostly the same. That a screen throws in another one
 * says nothing about this one, where it can have other data.
 */
export function different(problems: Problems) {
  let found = told.get(problems);
  if (!found) {
    const keyOf = (p: Problems[number]) =>
      JSON.stringify([p.stage, p.message, p.line]);
    found = [
      ...new Map(
        problems
          .filter((p) => p.stage !== "render" || !p.elsewhere)
          .map((p) => [keyOf(p), p]),
      ).values(),
    ];
    told.set(problems, found);
  }
  return found;
}
/** Why the canvas cannot show the file as it is now. */
export const useProblems = () =>
  useStudio((s) =>
    s.edit.diagnostics.length ? different(s.edit.diagnostics) : none,
  );
