import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { Tree, TreeItem } from "./tree";

const items = (
  <TreeItem value="a" title="House" description="Building">
    <TreeItem value="b" title="Room" href="/b">
      <TreeItem value="c" title="Shelf" />
    </TreeItem>
  </TreeItem>
);
const rows = (output: string) =>
  [...output.matchAll(/<(?:a|div) role="treeitem"[^>]*>/g)].map(([row]) => row);

it("shows what is open, with its level", () => {
  expect(rows(html(<Tree>{items}</Tree>))).toHaveLength(1);
  const some = rows(html(<Tree defaultExpanded={["a"]}>{items}</Tree>));
  expect(some).toHaveLength(2);
  expect(some[1]).toContain('aria-level="2"');
  expect(some[1]).toContain('aria-expanded="false"');
  expect(some[1]).toContain('href="/b"');
  const all = rows(html(<Tree defaultExpanded="all">{items}</Tree>));
  expect(all).toHaveLength(3);
  expect(all[2]).not.toContain("aria-expanded");
  expect(
    rows(
      html(
        <Tree expanded={[]} defaultExpanded="all">
          {items}
        </Tree>,
      ),
    ),
  ).toHaveLength(1);
});
it("can be chosen from only with a handler", () => {
  expect(html(<Tree>{items}</Tree>)).not.toContain("aria-selected");
  const chosen = rows(
    html(
      <Tree value="b" onValueChange={() => {}} defaultExpanded="all">
        {items}
      </Tree>,
    ),
  );
  expect(chosen.map((row) => /aria-selected="(\w+)"/.exec(row)![1])).toEqual([
    "false",
    "true",
    "false",
  ]);
});
it("gives attributes to the item, and its name to the row", () => {
  const output = html(
    <Tree>
      <TreeItem value="a" title="A" id="a" data-x="1" aria-label="House, A" />
    </Tree>,
  );
  expect(output).toMatch(/<li role="none" id="a" data-x="1"/);
  expect(rows(output)[0]).toContain('aria-label="House, A"');
});
