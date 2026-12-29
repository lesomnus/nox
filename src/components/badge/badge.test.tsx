import { createRef } from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { Badge } from "./badge";

it("is one span with the attributes of the page, and no control", () => {
  const output = html(
    <Badge
      ref={createRef<HTMLSpanElement>()}
      id="state"
      className="host"
      style={{ margin: 1 }}
      data-x="1"
    >
      Active
    </Badge>,
  );
  expect(output).toMatch(
    /^<span id="state" style="margin:1px" data-x="1" class="[^"]*_badge_[^"]*_neutral_[^"]* host" data-size="sm" data-tone="neutral">/,
  );
  expect(output).toContain(">Active</span>");
  expect(output).not.toMatch(/role=|tabindex|<button/);
});
it("hides the dot and the icon, which replaces it", () => {
  const dot = html(<Badge dot>On</Badge>);
  expect(dot).toMatch(/_dot_[^"]*" aria-hidden="true"/);
  const icon = html(
    <Badge dot icon={<svg />}>
      On
    </Badge>,
  );
  expect(icon).toContain('aria-hidden="true"><svg></svg>');
  expect(icon).not.toContain("_dot_");
  expect(html(<Badge>On</Badge>)).not.toContain("aria-hidden");
});
