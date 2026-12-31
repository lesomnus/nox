import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { UIProvider } from "@lesomnus/nox";
import { Stat } from "./stat";

it("is a group with the name of its label", () => {
  const output = html(<Stat label="Members" value={0} className="host" />);
  const id = /aria-labelledby="([^"]+)"/.exec(output)![1];
  expect(output).toContain(`id="${id}"`);
  expect(output).toMatch(/^<div role="group"[^>]* class="[^"]* host"/);
  // Zero is a value.
  expect(output).toMatch(/>0<\/div>/);
});
it("can be an item of a list, and have another name", () => {
  const output = html(
    <Stat role="listitem" aria-label="All members" label="Members" value="1" />,
  );
  expect(output).toMatch(/^<div role="listitem" aria-label="All members"/);
  expect(output).not.toContain("aria-labelledby");
});
it("says the direction in words, apart from what it means", () => {
  const output = html(
    <Stat label="Time" value="2" delta="8%" direction="up" tone="danger" />,
  );
  expect(output).toMatch(/<svg role="img" aria-label="Increase"/);
  expect(output).toMatch(/_delta_[^"]*_danger_/);
  const down = html(
    <UIProvider translate={(message) => `[${message}]`}>
      <Stat label="Time" value="2" delta="8%" direction="down" />
    </UIProvider>,
  );
  expect(down).toContain('aria-label="[Decrease]"');
  expect(down).toMatch(/_delta_[^"]*_neutral_/);
});
it("keeps the lines while it is pending", () => {
  const output = html(<Stat label="Time" pending description="since May" />);
  expect(output).toContain('aria-busy="true"');
  expect(output).toContain("Time");
  expect(output).not.toContain("since May");
  expect(output.match(/data-skeleton="placeholder"/g)).toHaveLength(2);
  expect(
    html(<Stat label="Time" pending />).match(/data-skeleton="placeholder"/g),
  ).toHaveLength(1);
});
it("shows a dash without a value", () => {
  expect(html(<Stat label="Time" />)).toContain("–");
});
it("is one link with the name of the label, which the value describes", () => {
  const output = html(
    <Stat variant="tile" href="/late" label="Late" value="3" />,
  );
  const link = /<a [^>]*>Late<\/a>/.exec(output)![0];
  expect(link).toContain('href="/late"');
  const id = /aria-describedby="([^"]+)"/.exec(link)![1];
  expect(output).toMatch(new RegExp(`id="${id}"[^>]*>3<`));
  expect(html(<Stat onClick={() => {}} label="Late" value="3" />)).toMatch(
    /<button [^>]*type="button"[^>]*>Late<\/button>/,
  );
  expect(
    html(<Stat onClick={() => {}} pressed label="Late" value="3" />),
  ).toMatch(/<button [^>]*aria-pressed="true"/);
  expect(html(<Stat label="Late" value="3" />)).not.toMatch(/<a |<button/);
});
