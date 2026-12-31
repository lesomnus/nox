import { useLayoutEffect, type RefObject } from "react";
import type { ResourceColumn } from "./resource-table";

const control = "a[href], button, input, select, textarea";
const picture = `${control}, img, svg, [role="img"], [data-skeleton]`;

/**
 * Marks each cell of the narrow layout with its part of the row, because the cells
 * are elements of the app and a style sheet knows them by number only. A row that
 * comes later is marked before it is drawn.
 */
export function useNarrowCells(
  section: RefObject<HTMLElement | null>,
  narrow: boolean,
  columns: readonly ResourceColumn[],
) {
  const primary = columns.flatMap((column, index) =>
    (column.narrow ?? (index ? "secondary" : "primary")) === "primary"
      ? [index]
      : [],
  );
  // The name of the record takes the space, so it is the one that grows.
  const title = primary.find((index) => columns[index]!.grow) ?? primary[0];
  const parts = columns
    .map((column, index) =>
      column.narrow === "hidden" || column.narrow === "details"
        ? column.narrow
        : !primary.includes(index)
          ? "meta"
          : index === title
            ? "title"
            : index < title!
              ? "lead"
              : "end",
    )
    .join(" ");
  const widths = columns.map((column) => column.width).join(" ");
  const labels = JSON.stringify(
    columns.map(({ narrow, label, header }) =>
      narrow === "details"
        ? (label ?? (typeof header === "string" ? header : ""))
        : "",
    ),
  );
  useLayoutEffect(() => {
    const table = section.current?.querySelector("table");
    if (!narrow || !table) return;
    const part = parts.split(" ");
    const width = widths.split(" ");
    const label: string[] = JSON.parse(labels);
    const first = part.indexOf("lead");
    const lead = part.reduce(
      (sum, name, index) => sum + (name === "lead" ? Number(width[index]) : 0),
      0,
    );
    table.style.setProperty("--nox-lead", `${lead}px`);
    const mark = () => {
      let controls = false;
      for (const cell of table.tHead?.rows[0]?.cells ?? []) {
        // The arrows of the header are one menu here.
        const own =
          !cell.querySelector("[data-nox-sort-by]") &&
          cell.querySelector(control);
        if (own) {
          cell.dataset.noxPart = "control";
          const label = own.matches("input") && own.getAttribute("aria-label");
          if (label) cell.dataset.label = label;
        } else delete cell.dataset.noxPart;
        controls ||= !!own;
      }
      table.tHead?.toggleAttribute("data-nox-controls", controls);
      for (const body of table.tBodies)
        for (const row of body.rows) {
          if (row.dataset.statusRow !== undefined) continue;
          for (const cell of row.cells) {
            if (cell.dataset.noxToggle !== undefined) continue;
            const index = cell.cellIndex;
            const name = part[index] ?? "meta";
            cell.dataset.noxPart = name;
            if (name === "lead")
              cell.style.setProperty("--nox-width", `${width[index]}px`);
            if (name === "details") cell.dataset.noxLabel = label[index];
            cell.toggleAttribute("data-first", index === first);
            cell.toggleAttribute(
              "data-nox-empty",
              (name === "meta" || name === "details") &&
                !cell.textContent?.trim() &&
                !cell.querySelector(picture),
            );
          }
        }
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(table, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [section, narrow, parts, widths, labels]);
}
