import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { UIProvider } from "@lesomnus/nox";
import { Pagination, pageNumbers } from "./pagination";

const go = () => {};

it("lists as many numbers on every page, so that the arrows do not move", () => {
  expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
  expect(pageNumbers(1, 10)).toEqual([1, 2, 3, 4, 5, 0, 10]);
  expect(pageNumbers(5, 10)).toEqual([1, 0, 4, 5, 6, 0, 10]);
  expect(pageNumbers(10, 10)).toEqual([1, 0, 6, 7, 8, 9, 10]);
  for (const pages of [8, 9, 30])
    for (let page = 1; page <= pages; page++) {
      const numbers = pageNumbers(page, pages);
      expect(numbers).toHaveLength(7);
      expect(numbers).toContain(page);
      // A gap stands for two pages at least.
      numbers.forEach((n, i) => {
        if (n === 0) expect(numbers[i + 1] - numbers[i - 1]).toBeGreaterThan(2);
      });
    }
});
it("shows nothing for one page", () => {
  expect(html(<Pagination page={1} pages={1} onPageChange={go} />)).toBe("");
  expect(html(<Pagination page={1} pages={0} onPageChange={go} />)).toBe("");
  expect(html(<Pagination page={1} onPageChange={go} />)).toBe("");
  expect(html(<Pagination page={2} onPageChange={go} />)).toContain("Page 2");
});
it("says where one is, and keeps the button at the end focusable", () => {
  const output = html(<Pagination page={3} pages={3} onPageChange={go} />);
  expect(output).toMatch(/^<nav aria-label="Pages"/);
  expect(output).toContain("3 / 3");
  expect(output).toContain("Page 3 of 3");
  expect(output.match(/aria-disabled="true"/g)).toHaveLength(1);
  expect(output).not.toContain('disabled=""');
});
it("marks the page among numbers and takes other texts", () => {
  const output = html(
    <UIProvider locale="de" translate={(m, v) => `[${m} ${v?.page ?? ""}]`}>
      <Pagination page={2} pages={1200} numbers onPageChange={go} />
    </UIProvider>,
  );
  expect(output).toMatch(
    /aria-label="\[Page \{page\} 2\]" aria-current="page"/,
  );
  expect(output).toContain(">1.200<");
  expect(
    html(
      <Pagination
        page={2}
        pages={3}
        previousLabel="Earlier"
        onPageChange={go}
      />,
    ),
  ).toContain("Earlier");
});
