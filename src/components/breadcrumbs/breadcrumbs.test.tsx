import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { Breadcrumb, Breadcrumbs } from "./breadcrumbs";

it("is a navigation with a list, and the page without a link is the open one", () => {
  const output = html(
    <Breadcrumbs>
      <Breadcrumb href="/a">Assets</Breadcrumb>
      <Breadcrumb>Laptop</Breadcrumb>
    </Breadcrumbs>,
  );
  expect(output).toMatch(/^<nav aria-label="Breadcrumb"[^>]*><ol role="list">/);
  expect(output).toMatch(/<a href="\/a"[^>]*>Assets<\/a>/);
  expect(output).toContain('<span aria-current="page">Laptop</span>');
  expect(output.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(2);
  expect(html(<Breadcrumbs aria-label="Place" />)).toContain(
    'aria-label="Place"',
  );
});
