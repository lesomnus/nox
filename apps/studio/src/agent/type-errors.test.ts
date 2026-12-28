import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { TaskWithDrafts } from "../client";
import type { TypeCheck } from "../client/protocol";
import { SaveButton, TypeErrors } from "./type-errors";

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
