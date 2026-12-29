import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { DangerZone, DangerZoneRow } from "./danger-zone";

it("is a region with the name of its title", () => {
  const output = html(
    <DangerZone title="Danger zone" description="For good." className="host">
      <DangerZoneRow
        label="Delete"
        description="All of it."
        action={<button>Delete</button>}
        className="row"
        data-x="1"
      />
    </DangerZone>,
  );
  const id = /^<section aria-labelledby="([^"]+)" class="[^"]* host"/.exec(
    output,
  )![1];
  expect(output).toMatch(new RegExp(`<h2 id="${id}"[^>]*>Danger zone</h2>`));
  expect(output).toMatch(/<div data-x="1" class="[^"]* row">/);
  expect(output).toContain("<button>Delete</button>");
});
it("takes another name and another level", () => {
  const output = html(
    <DangerZone title="Delete" titleAs="h3" aria-label="Delete account" />,
  );
  expect(output).toMatch(/^<section aria-label="Delete account"/);
  expect(output).not.toContain("aria-labelledby");
  expect(output).toContain("</h3>");
});
