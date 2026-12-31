import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { ToastProvider, useToast } from "@lesomnus/nox";

function Page() {
  return typeof useToast();
}
it("says what is missing without a provider", () => {
  expect(() => html(<Page />)).toThrow(/ToastProvider/);
  expect(
    html(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    ),
  ).toBe("function");
});
