import { expect, it } from "vitest";
import { componentIn, fileNameFor, sourceOf, templatesFor } from "./templates";

it.each([
  ["QA Settings", "qa-settings"],
  ["OrderList", "OrderList"],
  ["order_list.v2.tsx", "order_list.v2"],
  ["  Café & Bar!  ", "cafe-bar"],
  ["Lin’s page", "lins-page"],
  ["../../etc", "etc"],
  ["한글", ""],
])("names the file of “%s”", (name, file) => {
  expect(fileNameFor(name)).toBe(file);
});
it("names the component after the file", () => {
  expect(componentIn("qa-settings.tsx")).toBe("QaSettings");
});
it("has templates without Nox for an app without it", () => {
  for (const { jsx } of templatesFor(false)) {
    expect(jsx).not.toMatch(/<[A-Z]/);
    expect(sourceOf(jsx, "Page")).toMatch(/^export default function Page/);
  }
});
