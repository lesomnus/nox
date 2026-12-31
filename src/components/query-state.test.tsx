import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { List, ListItem } from "./list/list";
import { ResourceTable } from "./resource-table/resource-table";
import { TableCell, TableRow } from "./table/table";
import { Pagination } from "./pagination/pagination";
import { NumberField } from "./number-field/number-field";
import { Tree } from "./tree/tree";
import { readQuery } from "./query-state";

it("knows from a query what to show", () => {
  expect(readQuery({}, {}).pending).toBe(true);
  expect(readQuery({ data: [] }, {}).pending).toBe(false);
  // Many libraries have null for no error, and some for no data.
  expect(readQuery({ data: null, error: null }, {}).error).toBeNull();
  const failed = readQuery({ error: new Error("No network") }, {});
  expect(failed).toMatchObject({ pending: false, error: "No network" });
  expect(failed.onRetry).toBeUndefined();
  let reads = 0;
  readQuery({ error: "x", refetch: () => reads++ }, {}).onRetry!();
  expect(reads).toBe(1);
  // What is given by itself wins.
  expect(readQuery({}, { pending: false, error: "Own" })).toMatchObject({
    pending: false,
    error: "Own",
  });
});

it("shows a query in a list and a table", () => {
  const table = (query: object, rows?: boolean) =>
    html(
      <ResourceTable
        label="A"
        columns={[{ key: "a", header: "A", width: 80 }]}
        empty="Nothing"
        query={query}
      >
        {rows && (
          <TableRow>
            <TableCell>Row</TableCell>
          </TableRow>
        )}
      </ResourceTable>,
    );
  expect(table({})).toContain("data-skeleton-row");
  expect(table({ data: [] })).toContain("Nothing");
  expect(table({ data: [1] }, true)).not.toContain("Nothing");
  expect(table({ error: new Error("Broken") })).toContain("Broken");
  const list = html(
    <List query={{ error: "Broken", refetch: () => {} }}>
      <ListItem title="Still here" />
    </List>,
  );
  expect(list).toContain("Still here");
  expect(list).toContain("Retry");
});

it("counts pages from 0 and says 1", () => {
  const page = (props: object) =>
    html(
      <Pagination
        page={0}
        pages={3}
        zeroBased
        onPageChange={() => {}}
        {...props}
      />,
    );
  expect(page({})).toContain("Page 1 of 3");
  expect(page({ numbers: true })).toMatch(
    /aria-label="Page 1"[^>]*aria-current="page"/,
  );
});

it("takes a step as a text", () => {
  expect(html(<NumberField label="A" min={0} step="0.01" />)).toMatch(
    /(?=.*step="0.01")(?=.*inputmode="decimal")/i,
  );
});

it("nests a flat list of records", () => {
  const out = html(
    <Tree
      aria-label="Places"
      defaultExpanded="all"
      items={[
        { id: "room", parentId: "hq", title: "Room" },
        { id: "hq", parentId: null, title: "House" },
        { id: "shelf", parentId: "room", title: "Shelf" },
        { id: "lost", parentId: "gone", title: "Lost" },
        { id: "x", parentId: "y", title: "X" },
        { id: "y", parentId: "x", title: "Y" },
      ]}
    />,
  );
  const rows = [...out.matchAll(/<div role="treeitem"[^>]*>/g)].map(([row]) => [
    row.match(/data-value="(\w+)"/)![1],
    row.match(/aria-level="(\d)"/)![1],
  ]);
  // Nothing is lost: not a record in an unknown one, nor two in each other.
  expect(rows).toEqual([
    ["hq", "1"],
    ["room", "2"],
    ["shelf", "3"],
    ["lost", "1"],
    ["x", "1"],
    ["y", "1"],
  ]);
});
