import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { EmptyState } from "./empty-state";

it("renders only the parts that it has", () => {
  const output = html(
    <EmptyState title="Nothing" id="none" className="host" />,
  );
  expect(output).toMatch(/^<div id="none" class="[^"]* host"/);
  expect(output).toMatch(/<h3 class="[^"]*">Nothing<\/h3>/);
  expect(output).not.toMatch(/_icon_|_description_|_actions_/);
});
it("takes a level, and hides the icon", () => {
  const output = html(
    <EmptyState
      title="Nothing"
      titleAs="p"
      icon={<svg />}
      description="Yet."
      actions={<button>Add</button>}
    />,
  );
  expect(output).toMatch(/<p class="[^"]*">Nothing<\/p>/);
  expect(output).toContain('aria-hidden="true"><svg></svg>');
  expect(output).toContain("Yet.");
  expect(output).toContain("<button>Add</button>");
});
