import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { ScrollArea, useTheme } from "@lesomnus/nox";
import { paletteForTheme } from "@lesomnus/nox/editor";
import { select, useStudio } from "../state/store";
import { lineAt, locateLayers } from "../state/source";
import { highlightLines } from "./highlight";
import { onShowCode } from "./reveal";
import "./code.css";

/** The file as it is on disk, with the selected element marked. */
export function CodePanel() {
  const source = useStudio((s) => s.source);
  const model = useStudio((s) => s.model);
  const selected = useStudio((s) => s.selected);
  const { theme } = useTheme();
  const viewport = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => highlightLines(source), [source]);
  const ranges = useMemo(
    () => locateLayers(source, model.layers),
    [source, model],
  );
  const range = ranges.get(selected);
  const first = range ? lineAt(source, range.start) : 0;
  const last = range ? lineAt(source, range.end) : 0;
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
  useEffect(() => onShowCode((line) => scrollTo(line, true)), []);
  /** The innermost element that covers a line. */
  const layerAt = (line: number) => {
    let found = "";
    for (const [id, r] of ranges)
      if (lineAt(source, r.start) <= line && lineAt(source, r.end) >= line)
        found = id;
    return found;
  };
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
