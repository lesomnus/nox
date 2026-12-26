import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { ROOT } from "./nesting";
import {
  consented,
  isLoose,
  notify,
  potentialLayers,
  removeLayers,
  run,
} from "./store";
import { childrenOf, parentOf, pathTo } from "./tree";

// Rows and columns of a table, as one step that leaves every row with as many cells.

type Layers = readonly Layer[];
const own = (layer: Layer | undefined) =>
  layer && !layer.local && !layer.external && !layer.drawing ? layer.name : "";
const isTable = (l?: Layer) => ["Table", "table"].includes(own(l));
const isHeader = (l?: Layer) => ["TableHeader", "thead"].includes(own(l));
const isBody = (l?: Layer) => ["TableBody", "tbody"].includes(own(l));
const isSection = (l?: Layer) =>
  isHeader(l) || isBody(l) || ["TableFooter", "tfoot"].includes(own(l));
const isRow = (l?: Layer) => ["TableRow", "tr"].includes(own(l));
const isHeadCell = (l?: Layer) => ["TableHead", "th"].includes(own(l));
const isCell = (l?: Layer) =>
  isHeadCell(l) || ["TableCell", "td"].includes(own(l));

/** The children of a layer. A fragment is none, but holds some. */
const inside = (layers: Layers, id: string): Layer[] =>
  childrenOf(layers, id).flatMap((l) =>
    l.fragment ? inside(layers, l.id) : [l],
  );

const SPANS =
  "A cell of this table spans several rows. Set its rowSpan to 1 first.";
type Cell = { layer: Layer; start: number; end: number };
type Row = { layer: Layer; section: Layer; cells: Cell[]; width: number };
export type Table = {
  layer: Layer;
  sections: Layer[];
  rows: Row[];
  /** How many columns the widest row has. */
  width: number;
  /** What the selection is in. */
  section?: Layer;
  row?: Row;
  cell?: Cell;
  /** Why its columns can only be changed in the source. */
  problem?: string;
};

function span(cell: Layer) {
  const value = cell.fields.find((f) => f.name === "colSpan")?.value;
  return typeof value === "number" ? Math.max(1, Math.floor(value)) : 1;
}
/** Whether only code knows how many columns or rows a cell takes. */
const isUnknown = (cell: Layer, name: string) => {
  const field = cell.fields.find((f) => f.name === name);
  return !!field?.locked && !field.unlock;
};

/** The table that a layer is or is in, or undefined. */
export function tableAround(layers: Layers, id: string): Table | undefined {
  const path = pathTo(layers, id);
  const holders = path.filter((l) => isTable(l) || own(l) === "ResourceTable");
  const layer = holders.at(-1)!;
  const at = path.indexOf(layer);
  if (!isTable(layer)) return;
  const sections = inside(layers, layer.id).filter(isSection);
  let problem: string | undefined;
  const rows = sections.flatMap((section) =>
    inside(layers, section.id).flatMap((layer): Row[] => {
      if (!isRow(layer)) {
        problem ??= `${layer.name} decides about its own cells. Change it in the source.`;
        return [];
      }
      let start = 0;
      const cells = inside(layers, layer.id).map((cell) => {
        if (!isCell(cell) || !isLoose(cell))
          problem ??= `Code decides about a cell of this table. Change it in the source.`;
        else if (cell.scoped?.list)
          problem ??=
            "Code makes the cells of this table from a list. Change that in the source.";
        else if (isUnknown(cell, "colSpan") || isUnknown(cell, "rowSpan"))
          problem ??=
            "Code decides how much a cell of this table spans. Change it in the source.";
        else if (
          cell.fields.some((f) => f.name === "rowSpan" && Number(f.value) > 1)
        )
          problem ??= SPANS;
        const end = start + span(cell);
        const found = { layer: cell, start, end };
        start = end;
        return found;
      });
      return [{ layer, section, cells, width: start }];
    }),
  );
  const below = new Set(path.slice(at + 1).map((l) => l.id));
  const row = rows.find((r) => below.has(r.layer.id));
  return {
    layer,
    sections,
    rows,
    width: Math.max(0, ...rows.map((r) => r.width)),
    section: sections.find((s) => below.has(s.id)),
    row,
    cell: row?.cells.find((c) => below.has(c.layer.id)),
    problem,
  };
}

/** Where a new row goes, as the child of a section. */
export function rowPlace(
  layers: Layers,
  { row, section, sections }: Table,
  above: boolean,
) {
  const bodies = sections.filter(isBody);
  // What is below the header is the first row of the body.
  if (isHeader(row?.section ?? section) && !above && bodies[0])
    return { parent: bodies[0], index: 0 };
  const parent = row?.section ?? section ?? bodies.at(-1);
  if (!parent) return;
  // A row that code repeats has a place of its own in the section.
  const places = row ? pathTo(layers, row.layer.id) : [];
  const direct = places.find((l) => parentOf(layers, l.id) === parent);
  const index = direct?.index;
  return {
    parent,
    index: index === undefined ? undefined : index + (above ? 0 : 1),
  };
}

/** Every row gets a cell in front of this column, or its last one spans it as well. */
export function columnCommands(
  { rows, width }: Table,
  at: number,
): NodeCommand[] {
  return rows.flatMap(
    ({ layer, section, cells, width: count }): NodeCommand[] => {
      const over = cells.find((c) => c.start < at && at < c.end);
      // One cell below all columns stays one.
      const [only] = cells;
      const whole =
        cells.length === 1 && width > 1 && only.end - only.start === width
          ? only
          : undefined;
      const wide = over ?? whole;
      if (wide)
        return [
          {
            type: "set",
            id: wide.layer.id,
            name: "colSpan",
            value: wide.end - wide.start + 1,
          },
        ];
      const heads = cells.length
        ? cells.every((c) => isHeadCell(c.layer))
        : isHeader(section);
      const kinds = cellsOf(layer);
      const next = cells.find((c) => c.start >= at);
      return [
        {
          type: "insert",
          id: layer.id,
          name: kinds[heads ? 0 : 1],
          index: at < count ? next?.layer.index : undefined,
        },
      ];
    },
  );
}
const cellsOf = (row: Layer) =>
  own(row) === "tr"
    ? (["th", "td"] as const)
    : (["TableHead", "TableCell"] as const);

/** Every row loses its cell in this column, or the cell there spans one less. */
export const columnRemoval = ({ rows }: Table, at: number): NodeCommand[] =>
  rows.flatMap(({ cells }): NodeCommand[] => {
    const cell = cells.find((c) => c.start <= at && at < c.end);
    // A row without cells is none.
    if (!cell || (cells.length === 1 && cell.end - cell.start === 1)) return [];
    const { id } = cell.layer;
    const left = cell.end - cell.start - 1;
    if (!left) return [{ type: "remove", id }];
    return left === 1
      ? [{ type: "unset", id, name: "colSpan" }]
      : [{ type: "set", id, name: "colSpan", value: left }];
  });

const touched = (commands: readonly NodeCommand[]) =>
  commands.flatMap((c) => ("id" in c && c.id !== ROOT ? [c.id] : []));

function addRow(table: Table, above: boolean) {
  if (table.problem === SPANS) return void notify(SPANS);
  const place = rowPlace(potentialLayers(), table, above);
  if (!place) return;
  const { parent, index } = place;
  const name = own(table.layer) === "table" ? "tr" : "TableRow";
  return consented([parent.id], false, () =>
    run(
      { type: "insert", id: parent.id, name, index },
      { follow: "new", summary: "Add row" },
    ),
  );
}
function addColumn(table: Table, at: number) {
  if (table.problem) return void notify(table.problem);
  const commands = columnCommands(table, at);
  return consented(touched(commands), false, () =>
    run(commands, { summary: "Add column" }),
  );
}
function removeColumn(table: Table) {
  const { problem, cell, row, width } = table;
  if (!cell || !row) return;
  if (problem) return void notify(problem);
  if (width < 2)
    return void notify("This is the only column. Delete the table instead.");
  const commands = columnRemoval(table, cell.start);
  const place = row.cells.indexOf(cell);
  const next = row.cells[place + 1] ?? row.cells[place - 1];
  return consented(touched(commands), true, () =>
    run(commands, {
      ...(next && { follow: [next.layer.id] }),
      summary: "Remove column",
    }),
  );
}
function removeRow({ row, problem }: Table) {
  if (problem === SPANS) return void notify(SPANS);
  if (row) return removeLayers([row.layer.id]);
}

/** What can be done to the rows and columns around a layer, for menus and the inspector. */
export function tableActions(layers: Layers, id: string) {
  const table = tableAround(layers, id);
  if (!table) return [];
  const { cell, row, width, rows } = table;
  const inHeader = isHeader(row?.section ?? table.section);
  const add = (label: string, act: () => unknown) => ({
    label,
    run: () => void act(),
  });
  return [
    ...(row && !inHeader
      ? [add("Add row above", () => addRow(table, true))]
      : []),
    ...(rowPlace(layers, table, false)
      ? [add(row ? "Add row below" : "Add row", () => addRow(table, false))]
      : []),
    ...(cell
      ? [
          add("Add column before", () => addColumn(table, cell.start)),
          add("Add column after", () => addColumn(table, cell.end)),
        ]
      : rows.length
        ? [add("Add column", () => addColumn(table, width))]
        : []),
    ...(row
      ? [
          // One element makes every row of a list.
          add(row.layer.scoped?.list ? "Remove all rows" : "Remove row", () =>
            removeRow(table),
          ),
        ]
      : []),
    ...(cell ? [add("Remove column", () => removeColumn(table))] : []),
  ];
}
