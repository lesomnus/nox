import type { Model } from "../../../../tooling/catalog";
import type { EditState } from "../client";
import { lintSource, type Issue } from "./lint";
import { useStudio, type StudioState } from "./store";

let last: { source: string; model: Model; issues: Issue[] } | undefined;
/** Checked once per version, however many views show the result. */
function issuesOf({ source, model }: StudioState) {
  if (last?.source !== source || last.model !== model)
    last = {
      source,
      model,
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
        ...lintSource(source, model.layers),
      ],
    };
  return last.issues;
}
export const useIssues = () => useStudio(issuesOf);

const none: EditState["diagnostics"] = [];
/** Why the canvas cannot show the file as it is now. */
export const useProblems = () =>
  useStudio((s) => (s.edit.diagnostics.length ? s.edit.diagnostics : none));
