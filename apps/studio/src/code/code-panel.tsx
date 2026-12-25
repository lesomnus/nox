import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { ScrollArea, useTheme } from "@lesomnus/nox";
import { paletteForTheme } from "@lesomnus/nox/editor";
import { select, useStudio } from "../state/store";
import { useProblems } from "../state/issues";
import { lineAt } from "../state/source";
import { highlightLines } from "./highlight";
import { onShowCode } from "./reveal";
import "./code.css";

/** The version on the canvas with the selected element marked, or the text that has problems. */
export function CodePanel() {
  const problems = useProblems();
  const source = useStudio((s) =>
    s.edit.diagnostics.length ? s.edit.source : s.source,
  );
  const shown = useStudio((s) => s.source);
  const model = useStudio((s) => s.model);
  const selected = useStudio((s) => s.selected);
  const { theme } = useTheme();
  const viewport = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => highlightLines(source), [source]);
  const ranges = useMemo(
    () =>
      source === shown
        ? model.layers.map(({ id, start, end }) => ({
            id,
            first: lineAt(source, start),
            last: lineAt(source, end),
          }))
        : [],
    [source, shown, model],
  );
  const range = ranges.find((r) => r.id === selected);
  const first = range?.first ?? 0;
  const last = range?.last ?? 0;
  const scrollTo = (line: number, force = false) => {
    const pane = viewport.current;
    const row = pane?.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (!pane || !row) return;
    const top =
      row.getBoundingClientRect().top -
      pane.getBoundingClientRect().top +
      pane.scrollTop;
    if (
      force ||
      top < pane.scrollTop ||
      top > pane.scrollTop + pane.clientHeight - 40
    )
      pane.scrollTop = top - pane.clientHeight / 3;
  };
  useLayoutEffect(() => {
    if (first) scrollTo(first);
  }, [first]);
  useLayoutEffect(() => {
    // The scrolling element belongs to ScrollArea. The keyboard needs to reach it.
    const pane = viewport.current;
    if (!pane) return;
    pane.tabIndex = 0;
    pane.setAttribute("role", "region");
    pane.setAttribute("aria-label", "Source code");
  }, []);
  useEffect(() => onShowCode((line) => scrollTo(line, true)), []);
  /** The innermost element that covers a line. */
  const layerAt = (line: number) =>
    ranges.filter((r) => r.first <= line && r.last >= line).at(-1)?.id ?? "";
  const palette = paletteForTheme("muted", theme);
  return (
    <ScrollArea
      viewportRef={viewport}
      horizontalScrollbar
      scrollbarLabel="Scroll code"
      horizontalScrollbarLabel="Scroll code horizontally"
      className="code"
      style={
        {
          "--code-comment": palette.comment,
          "--code-string": palette.string,
          "--code-number": palette.number,
          "--code-keyword": palette.keyword,
          "--code-tag": palette.title,
          "--code-attr": palette.attr,
        } as React.CSSProperties
      }
    >
      <pre aria-label={`Source of ${model.file}`}>
        {lines.map((tokens, index) => {
          const line = index + 1;
          return (
            <div
              key={index}
              data-line={line}
              data-selected={line >= first && line <= last}
              data-problem={problems.some((p) => p.line === line) || undefined}
              title={problems.find((p) => p.line === line)?.message}
              onClick={() => {
                if (getSelection()?.isCollapsed !== false)
                  select(layerAt(line));
              }}
            >
              <span className="code-number" aria-hidden="true">
                {line}
              </span>
              <code>
                {tokens.map((token, i) => (
                  <span key={i} data-kind={token.kind}>
                    {token.text}
                  </span>
                ))}
              </code>
            </div>
          );
        })}
      </pre>
    </ScrollArea>
  );
}
