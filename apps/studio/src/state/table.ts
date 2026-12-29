import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import { isLockedLayer } from "./aside";
import { componentOf, refusal, ROOT } from "./nesting";
import {
  consented,
  getState,
  isLoose,
  notify,
  potentialLayers,
  removeLayers,
  run,
  selectAll,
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
  const titles = rows
    .filter((r) => isHeader(r.section))
    .flatMap((r) => r.cells.map((c) => contentOf(c.layer)));
  let number = width + 1;
  while (titles.includes(`Column ${number}`)) number++;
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
      if (isHeader(section)) {
        const named = headCommands(
          layer,
          cells.map((c) => c.layer),
          next?.layer,
          `Column ${number}`,
        );
        if (named) return named;
      }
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
const contentOf = (layer: Layer) =>
  layer.fields.find((f) => f.name === "content" && !f.locked)?.value;
/** A cell of the header with a name of its own, in front of `next` or at the end. */
function headCommands(
  row: Layer,
  cells: readonly Layer[],
  next: Layer | undefined,
  title: string,
): NodeCommand[] | undefined {
  if (own(row) !== "tr")
    return [
      {
        type: "paste",
        id: row.id,
        source: `<TableHead>${title}</TableHead>`,
        index: next?.index,
      },
    ];
  // Plain elements cannot be pasted, but a cell can look like the one beside it.
  const beside = next ?? cells.at(-1);
  if (
    !beside ||
    !isHeadCell(beside) ||
    typeof contentOf(beside) !== "string" ||
    beside.fields.some((f) => f.name === "colSpan" && f.value !== undefined)
  )
    return;
  const { id } = beside;
  return [
    { type: "duplicate", id },
    { type: "set", id, name: "content", value: title },
    // The ID is that of the first of the two.
    ...(next ? [] : [{ type: "reparent" as const, id, parent: row.id }]),
  ];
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
  const { revision } = getState().model;
  if (table.problem === SPANS) return void notify(SPANS);
  const place = rowPlace(potentialLayers(), table, above);
  if (!place) return;
  const { parent, index } = place;
  const name = own(table.layer) === "table" ? "tr" : "TableRow";
  return consented([parent.id], false, "Add row", () =>
    run(
      { type: "insert", id: parent.id, name, index },
      { at: revision, follow: "new", summary: "Add row" },
    ),
  );
}
function addColumn(table: Table, at: number) {
  const { revision } = getState().model;
  if (table.problem) return void notify(table.problem);
  const commands = columnCommands(table, at);
  return consented(touched(commands), false, "Add column", () =>
    run(commands, { at: revision, summary: "Add column" }),
  );
}
function removeColumn(table: Table) {
  const { problem, cell, row, width } = table;
  const { revision } = getState().model;
  if (!cell || !row) return;
  if (problem) return void notify(problem);
  if (width < 2)
    return void notify("This is the only column. Delete the table instead.");
  const commands = columnRemoval(table, cell.start);
  const place = row.cells.indexOf(cell);
  const next = row.cells[place + 1] ?? row.cells[place - 1];
  return consented(touched(commands), true, "Remove column", () =>
    run(commands, {
      at: revision,
      ...(next && { follow: [next.layer.id] }),
      summary: "Remove column",
    }),
  );
}
function removeRow({ row, problem }: Table) {
  if (problem === SPANS) return void notify(SPANS);
  if (row) return removeLayers([row.layer.id]);
}

/**
 * Where a part of a table goes that somebody adds to the table or one of its sections: a row to the
 * body, and a cell to the last row.
 */
export function partHome(layers: Layers, layer: Layer, name: string) {
  if (!isTable(layer) && !isSection(layer)) return;
  const table = tableAround(layers, layer.id);
  if (!table) return;
  const part = componentOf(name);
  const isIn = (s: Layer) => s === layer || isTable(layer);
  if (["TableRow", "tr"].includes(part)) {
    const parent = table.sections.filter(isBody).at(-1);
    return isTable(layer) && parent && !refusal(layers, parent, name)
      ? parent
      : undefined;
  }
  if (!["TableHead", "TableCell", "th", "td"].includes(part)) return;
  const row = table.rows.filter((r) => isIn(r.section)).at(-1)?.layer;
  return row && !refusal(layers, row, name) ? row : undefined;
}
/** Whether a new cell means a whole column, so that no row gets longer than the others. */
export function meansColumn(layers: Layers, parent: Layer, name: string) {
  if (!["TableHead", "TableCell", "th", "td"].includes(componentOf(name)))
    return;
  const table = isRow(parent) ? tableAround(layers, parent.id) : undefined;
  const row = table?.rows.find((r) => r.layer === parent);
  return table && row && table.rows.length > 1 && row.width >= table.width
    ? { table, row }
    : undefined;
}
/** Adds what has to fit the rest of a table, or returns nothing for anything else. */
export function insertPart(parent: string, name: string, index?: number) {
  const { layers, revision } = getState().model;
  const layer = layers.find((l) => l.id === parent);
  if (!layer) return;
  const column = meansColumn(layers, layer, name);
  if (column) {
    const { table, row } = column;
    const next =
      index === undefined
        ? undefined
        : row.cells.find((c) => (c.layer.index ?? 0) >= index);
    return addColumn(table, next?.start ?? table.width) ?? true;
  }
  const part = componentOf(name);
  if (!isTable(layer) || !["TableHeader", "thead"].includes(part)) return;
  const { sections, width } = tableAround(layers, parent)!;
  // It comes before all rows, wherever the selection is.
  const at = sections[0]?.index;
  if (at === undefined) return;
  const titles = Array.from(
    { length: width },
    (_, i) => `    <TableHead>Column ${i + 1}</TableHead>`,
  );
  return consented([parent], false, "Add header", () =>
    run(
      part === "thead" || !width
        ? { type: "insert", id: parent, name, index: at }
        : {
            type: "paste",
            id: parent,
            source: `<TableHeader>\n  <TableRow>\n${titles.join("\n")}\n  </TableRow>\n</TableHeader>`,
            index: at,
          },
      { at: revision, follow: "new", summary: "Add header" },
    ),
  );
}

/** Selects these cells. The one that somebody is in leads. */
function selectCells(cells: readonly Cell[], lead: Cell | undefined) {
  const ids = cells
    .map((c) => c.layer.id)
    .filter((id) => id !== lead?.layer.id && !isLockedLayer(id));
  selectAll(lead ? [...ids, lead.layer.id] : ids);
}
/** The cells of a column, without those of a header, which look different. */
export const cellsOfColumn = ({ rows, row }: Table, at: Cell) =>
  rows
    .filter((r) => isHeader(r.section) === isHeader(row?.section))
    .flatMap((r) =>
      r.cells.filter((c) => c.start < at.end && at.start < c.end),
    );
/** All cells of a section, or of the body for the table itself. */
const cellsOfSection = ({ rows, section }: Table) =>
  rows
    .filter((r) => (section ? r.section === section : isBody(r.section)))
    .flatMap((r) => r.cells);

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
    ...(cell
      ? [
          add("Select all cells of this column", () =>
            selectCells(cellsOfColumn(table, cell), cell),
          ),
        ]
      : []),
    ...(row?.cells.length
      ? [
          add("Select all cells of this row", () =>
            selectCells(row.cells, cell),
          ),
        ]
      : []),
    ...(cellsOfSection(table).length
      ? [
          add(
            inHeader ? "Select all cells of the header" : "Select all cells",
            () => selectCells(cellsOfSection(table), cell),
          ),
        ]
      : []),
  ];
}
