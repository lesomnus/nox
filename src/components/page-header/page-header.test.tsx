import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { PageHeader } from "./page-header";

it("is a header with one heading of any level", () => {
  const output = html(<PageHeader title="Team" className="host" lang="en" />);
  expect(output).toMatch(/^<header lang="en" class="[^"]* host">/);
  expect(output).toMatch(/<h1 class="[^"]*">Team<\/h1>/);
  expect(html(<PageHeader title="Team" titleAs="h2" titleId="t" />)).toMatch(
    /<h2 id="t"/,
  );
});
it("reads the parts in the order of the screen", () => {
  const output = html(
    <PageHeader
      title="TITLE"
      description="DESCRIPTION"
      breadcrumb="BREADCRUMB"
      leading="LEADING"
      actions="ACTIONS"
      metadata="METADATA"
      tabs="TABS"
    />,
  );
  expect(
    output
      .replace(/<[^>]+>/g, " ")
      .trim()
      .split(/\s+/),
  ).toEqual([
    "BREADCRUMB",
    "LEADING",
    "TITLE",
    "DESCRIPTION",
    "ACTIONS",
    "METADATA",
    "TABS",
  ]);
});
it("has no empty elements for what is left out", () => {
  expect(
    html(<PageHeader title="Team" actions={false} metadata={null} />),
  ).not.toMatch(/_actions_|_metadata_|_tabs_|_breadcrumb_|_leading_/);
});
