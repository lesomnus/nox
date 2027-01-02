import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { TaskWithDrafts } from "../client";
import type { TypeCheck } from "../client/protocol";
import { appInfo, setApp } from "../state/app";
import { SaveButton, TypeErrors, withoutSettings } from "./type-errors";

// It follows the page, and there is none.
vi.mock("./diff-view", () => ({ DiffDialog: () => null }));

const shown = (state: TypeCheck["state"], count = 0) => {
  const errors = [{ document: "d", line: 1, message: "No." }].slice(0, count);
  const task = {
    step: 1,
    drafts: [],
    types: { state, count, errors },
  } as unknown as TaskWithDrafts;
  const html =
    renderToStaticMarkup(
      createElement(TypeErrors, { task, read: async () => [] }),
    ) +
    renderToStaticMarkup(
      createElement(SaveButton, { task, save: async () => 0 }),
    );
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

it("offers a plain Save only if the draft was checked, or nothing can check it", () => {
  expect(shown("done")).toBe("Save");
  expect(shown("unknown")).toBe("Save");
  expect(shown("checking")).toBe(
    "The types are still being checked. Save unchecked",
  );
  expect(shown("failed")).toBe(
    "The types could not be checked. Save unchecked",
  );
});

it("names the whole path of a file that is not in the draft", () => {
  const errors = [
    { path: "src/app/router.tsx", line: 5, message: "No id." },
    { path: "src/app/words.ts", line: 6, message: "No word." },
  ];
  const types = { state: "done", count: 2, errors };
  const task = { step: 1, drafts: [], types } as unknown as TaskWithDrafts;
  const html = renderToStaticMarkup(
    createElement(TypeErrors, { task, read: async () => [] }),
  );
  expect(html).toContain("2 errors with this draft");
  expect(html).toContain("src/app/router.tsx, line 5, not in this draft");
  expect(html).toContain("src/app/words.ts, line 6, not in this draft");
  // Only a screen can be opened.
  expect(html.match(/<button/g)).toHaveLength(1);
});

it("says what an app without settings for the compiler gets", () => {
  const said = (state: TypeCheck["state"], ...paths: string[]) => {
    const types = { state, count: 0, errors: [] };
    return withoutSettings({ types } as unknown as TaskWithDrafts, paths);
  };
  const before = appInfo();
  expect(said("done", "a.tsx")).toBeUndefined();
  setApp({ ...before, withoutConfig: true });
  try {
    const unchecked = "Types are not checked: this app has no tsconfig.json.";
    expect(said("unknown", "a.tsx")).toBe(unchecked);
    expect(said("done", "a.jsx")).toBe(unchecked);
    expect(said("done", "a.jsx", "b.tsx")).toBe(
      "Types are checked without strict rules: this app has no tsconfig.json.",
    );
    // There is something else to say, or nothing to check.
    expect(said("checking", "a.tsx")).toBeUndefined();
    expect(said("done", "a.module.css")).toBeUndefined();
  } finally {
    setApp(before);
  }
});
