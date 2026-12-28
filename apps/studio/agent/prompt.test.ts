import { expect, it } from "vitest";
import type { ChatEvent, ChatSelection } from "../src/client/chat";
import {
  buildPrompt,
  toolAnswer,
  toolProblem,
  toolTargets,
  toolTitle,
} from "./prompt";

it("survives what a model may send", () => {
  expect(toolTitle("studio_undo", {})).toBe("Took back the last edit");
  expect(toolTitle("studio_undo", { steps: 2 })).toBe(
    "Took back the last 2 edits",
  );
  expect(toolTitle("studio_read", { path: "src/a/card.tsx" })).toBe(
    "Read card.tsx",
  );
});

it("adds the answer of the person to a question", () => {
  const answer = (text: string) =>
    toolAnswer("studio_request_scope", JSON.stringify({ answer: text }));
  expect(answer("denied")).toBe("You refused");
  expect(answer("none yet")).toBeUndefined();
  expect(toolAnswer("studio_read", "{}")).toBeUndefined();
});

it("does not show a check as an edit", () => {
  const commands = [{ type: "set", id: "n0", name: "gap", value: 8 }];
  const input = { path: "a.tsx", revision: "r1", commands, dry_run: true };
  expect(toolTitle("studio_edit", input)).toBe("Checked 1 change to a.tsx");
  expect(toolTargets("studio_edit", input)).toBeUndefined();
});

it("tells the person about a failed call without the words for the agent", () => {
  const failed = (code: string, reason?: string) =>
    toolProblem(
      JSON.stringify({
        error: { code, message: "Call studio_commit.", details: { reason } },
      }),
    );
  expect(failed("nothing_changed")).toEqual({
    detail: "Nothing has changed yet.",
    told: "Call studio_commit.",
  });
  const { detail } = failed("edit_rejected", "unknown_property");
  expect(detail).toBe("The element has no such property.");
  // Whatever comes later has words of its own as well.
  expect(failed("something_new").detail).toBe("This did not work.");
  expect(toolProblem("spawn ENOENT")).toEqual({
    detail: "This did not work.",
    told: "spawn ENOENT",
  });
});

it("says which file earlier turns were about, once the person has another one open", () => {
  const on = (path: string): ChatSelection => ({
    ...{ path, node: null, name: "", component: null },
  });
  const turns = (...paths: string[]) =>
    paths.map(
      (path, i): ChatEvent => ({
        ...{ id: i + 1, turn: i + 1, type: "turn" },
        ...{ prompt: `Request ${i + 1}`, selection: on(path) },
      }),
    );
  const told = (now: string, ...before: string[]) =>
    buildPrompt("Go", on(now), turns(...before));

  const other = told("src/mobile.tsx", "src/projects.tsx");
  expect(other).toContain("Person, about projects.tsx: Request 1");
  expect(other).toContain("Earlier turns were about projects.tsx. Now");
  expect(other).toContain("has mobile.tsx open");
  const some = told("src/a.tsx", "src/a.tsx", "src/b.tsx", "src/c.tsx");
  expect(some).toContain("Some earlier turns were about b.tsx and c.tsx.");
  // Files with the same name in two folders.
  expect(told("one/card.tsx", "two/card.tsx")).toContain(
    "were about two/card.tsx. Now the person has one/card.tsx open",
  );
  const same = told("src/a.tsx", "src/a.tsx");
  expect(same).toContain("Person: Request 1");
  expect(same).not.toContain("were about");
});
