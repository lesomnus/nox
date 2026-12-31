import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { UIProvider } from "@lesomnus/nox";
import { BarList, Meter } from "./meter";

const shares = (output: string) =>
  [...output.matchAll(/--nox-share:([\d.]+)/g)].map((match) => +match[1]);

it("is a meter with its value in words", () => {
  const output = html(
    <Meter label="Storage" value={120} max={100} valueText="120 of 100 GB" />,
  );
  expect(output).toMatch(/^<div role="meter"/);
  expect(output).toContain('aria-valuenow="100"');
  expect(output).toContain('aria-valuemax="100"');
  expect(output).toContain('aria-valuetext="120 of 100 GB"');
  const id = /aria-labelledby="([^"]+)"/.exec(output)![1];
  expect(output).toContain(`<span id="${id}">Storage</span>`);
  expect(shares(output)).toEqual([1]);
});
it("compares the rows with the greatest one, or with `max`", () => {
  const items = [
    { label: "A", value: 1500 },
    { label: "B", value: 750, tone: "danger" as const, href: "/b" },
    { label: "C", value: 0, valueText: "none" },
  ];
  const output = html(
    <UIProvider locale="de">
      <BarList items={items} aria-label="Types" />
    </UIProvider>,
  );
  expect(shares(output)).toEqual([1, 0.5, 0]);
  expect(output).toContain("1.500");
  expect(output).toContain(">none<");
  expect(output).toMatch(/<a [^>]*href="\/b"[^>]*>B<\/a>/);
  expect(shares(html(<BarList items={items} max={3000} />))).toEqual([
    0.5, 0.25, 0,
  ]);
  expect(shares(html(<BarList items={[{ label: "A", value: 0 }]} />))).toEqual([
    0,
  ]);
  expect(html(<BarList items={[]} />)).toMatch(/^<ul[^>]*><\/ul>$/);
});
