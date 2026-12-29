import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { UIProvider } from "@lesomnus/nox";
import { Alert } from "./alert";

it.each([
  ["info", "status"],
  ["success", "status"],
  ["warning", "alert"],
  ["danger", "alert"],
] as const)("%s has the role %s", (tone, role) => {
  const output = html(<Alert tone={tone} title="Text" className="host" />);
  expect(output).toMatch(
    new RegExp(`^<div role="${role}" class="[^"]*_${tone}_[^"]* host"`),
  );
  expect(output).toMatch(/aria-hidden="true"><svg/);
});
it("lets the page choose the role and the icon", () => {
  const output = html(
    <Alert tone="danger" role="note" icon={null}>
      Text
    </Alert>,
  );
  expect(output).toMatch(/^<div role="note"/);
  expect(output).not.toContain("<svg");
  expect(html(<Alert icon={<i />}>Text</Alert>)).toContain("<i></i>");
});
it("has a button to close it only if the app can", () => {
  expect(html(<Alert>Text</Alert>)).not.toContain("<button");
  expect(html(<Alert onDismiss={() => {}}>Text</Alert>)).toMatch(
    /<button[^>]* type="button"[^>]* aria-label="Dismiss"/,
  );
  const translated = html(
    <UIProvider translate={(message) => `[${message}]`}>
      <Alert onDismiss={() => {}} />
      <Alert onDismiss={() => {}} dismissLabel="Close" />
    </UIProvider>,
  );
  expect(translated).toContain('aria-label="[Dismiss]"');
  expect(translated).toContain('aria-label="Close"');
});
