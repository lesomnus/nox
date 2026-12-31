import { useLayoutEffect, type RefObject } from "react";
import type { ResourceColumn } from "./resource-table";

const control = "a[href], button, input, select, textarea";
const picture = `${control}, img, svg, [role="img"], [data-skeleton]`;

const dash = /^[-‐-―−]?$/;
let titles = 0;

/** The name of a column as a text. */
export const columnLabel = ({ label, header }: ResourceColumn) =>
  label ?? (typeof header === "string" ? header : "");

/**
 * Marks each cell of the narrow layout with its part of the row, because the cells
 * are elements of the app and a style sheet knows them by number only. A row that
 * comes later is marked before it is drawn. The alignment of a column is a mark as well,
 * in both layouts.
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
    columns.map((column) =>
      column.narrow === "details" || column.narrowLabel === true
        ? columnLabel(column)
        : column.narrowLabel || "",
    ),
  );
  const nothing = JSON.stringify(
    columns.map(({ narrowEmpty = [] }) =>
      typeof narrowEmpty === "string" ? [narrowEmpty] : narrowEmpty,
    ),
  );
  const alignment = columns.some((column) => column.align)
    ? columns.map((column) => column.align ?? "start").join(" ")
    : "";
  useLayoutEffect(() => {
    const table = section.current?.querySelector("table");
    if (!table) return;
    const align = alignment.split(" ");
    const alignCells = () => {
      for (const row of table.rows) {
        if (row.dataset.statusRow !== undefined) continue;
        for (const cell of row.cells) {
          const value = align[cell.cellIndex];
          if (value) cell.dataset.noxAlign = value;
          else delete cell.dataset.noxAlign;
        }
      }
    };
    alignCells();
    if (!narrow) {
      if (!alignment) return;
      const observer = new MutationObserver(alignCells);
      observer.observe(table, { childList: true, subtree: true });
      return () => observer.disconnect();
    }
    const part = parts.split(" ");
    const width = widths.split(" ");
    const label: string[] = JSON.parse(labels);
    const empty: string[][] = JSON.parse(nothing);
    const first = part.indexOf("lead");
    const lead = part.reduce(
      (sum, name, index) => sum + (name === "lead" ? Number(width[index]) : 0),
      0,
    );
    table.style.setProperty("--nox-lead", `${lead}px`);
    /** No dot at the end of a line. */
    const breakLines = () => {
      const rtl = getComputedStyle(table).direction === "rtl";
      const cells = [
        ...table.querySelectorAll<HTMLElement>(
          ':scope > tbody > tr > [data-nox-part="meta"]:not([data-nox-empty])',
        ),
      ];
      const starts = cells.map((cell) => cell.offsetLeft);
      cells.forEach((cell, index) => {
        const next = cells[index + 1];
        const wraps =
          next?.parentElement === cell.parentElement &&
          (rtl
            ? starts[index + 1]! >= starts[index]!
            : starts[index + 1]! <= starts[index]!);
        cell.toggleAttribute("data-nox-break", wraps);
      });
    };
    const mark = () => {
      alignCells();
      let controls = false;
      for (const cell of table.tHead?.rows[0]?.cells ?? []) {
        // The arrows of the header are one menu here.
        const own = cell.querySelector(control);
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
          let title: HTMLElement | undefined;
          for (const cell of row.cells) {
            if (cell.dataset.noxToggle !== undefined) {
              // Which row it is, for a screen reader.
              if (title) {
                title.id ||= `nox-row-title-${++titles}`;
                cell.firstElementChild?.setAttribute(
                  "aria-describedby",
                  title.id,
                );
              }
              continue;
            }
            const index = cell.cellIndex;
            const name = part[index] ?? "meta";
            cell.dataset.noxPart = name;
            if (name === "lead")
              cell.style.setProperty("--nox-width", `${width[index]}px`);
            if (name === "title") title = cell;
            if (label[index]) cell.dataset.noxLabel = label[index];
            else delete cell.dataset.noxLabel;
            const text = cell.textContent?.trim() ?? "";
            cell.toggleAttribute("data-first", index === first);
            cell.toggleAttribute(
              "data-nox-empty",
              (name === "meta" || name === "details" || name === "end") &&
                (dash.test(text) || !!empty[index]?.includes(text)) &&
                !cell.querySelector(picture),
            );
          }
        }
      breakLines();
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(table, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    const size =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(breakLines);
    size?.observe(table);
    return () => {
      observer.disconnect();
      size?.disconnect();
    };
  }, [section, narrow, parts, widths, labels, nothing, alignment]);
}
