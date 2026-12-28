import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScrollArea } from "@lesomnus/nox";
import { select, useStudio } from "../state/store";
import { useProblems } from "../state/issues";
import { useSheetFile } from "../state/sheets";
import { lineAt } from "../state/source";
import { useCodeColors } from "./colors";
import { highlightLines, type Token } from "./highlight";
import { hideSheet, onShowCode, useShownSheet } from "./reveal";
import "./code.css";

/** The version on the canvas with the selected element marked, or the text that has problems. */
export function CodePanel() {
  const document = useShownSheet();
  const sheet = useSheetFile(document);
  const selected = useStudio((s) => s.selected);
  const before = useRef(selected);
  // A person who goes on with another layer is done with the style sheet.
  useEffect(() => {
    if (before.current !== selected) hideSheet();
    before.current = selected;
  }, [selected]);
  return sheet ? (
    <SheetCode path={sheet.path} source={sheet.source} />
  ) : (
    <ScreenCode />
  );
}

function SheetCode({ path, source }: { path: string; source: string }) {
  const colors = useCodeColors();
  const viewport = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const lines = useMemo(() => highlightLines(source), [source]);
  useEffect(() => onShowCode(setShown), []);
  useEffect(() => {
    const row = viewport.current?.querySelector(`[data-line="${shown}"]`);
    row?.scrollIntoView({ block: "center" });
  }, [shown]);
  return (
    <div className="code-sheet">
      <p>
        {path}
        <button type="button" data-nox-focus-ring="" onClick={hideSheet}>
          Back to the screen
        </button>
      </p>
      <ScrollArea
        viewportRef={viewport}
        horizontalScrollbar
        scrollbarLabel="Scroll code"
        horizontalScrollbarLabel="Scroll code horizontally"
        className="code"
        style={colors}
      >
        <pre aria-label={`Source of ${path}`}>
          {lines.map((tokens, index) => (
            <div
              key={index}
              data-line={index + 1}
              data-selected={index + 1 === shown}
            >
              <Line number={index + 1} tokens={tokens} />
            </div>
          ))}
        </pre>
      </ScrollArea>
    </div>
  );
}
const Line = ({ number, tokens }: { number: number; tokens: Token[] }) => (
  <>
    <span className="code-number" aria-hidden="true">
      {number}
    </span>
    <code>
      {tokens.map((token, i) => (
        <span key={i} data-kind={token.kind}>
          {token.text}
        </span>
      ))}
    </code>
  </>
);

function ScreenCode() {
  const problems = useProblems();
  const source = useStudio((s) =>
    s.edit.diagnostics.length ? s.edit.source : s.source,
  );
  const shown = useStudio((s) => s.source);
  const model = useStudio((s) => s.model);
  const selected = useStudio((s) => s.selected);
  const colors = useCodeColors();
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
  // The line that somebody asked for, until they go on to other code.
  const [asked, setAsked] = useState(0);
  useEffect(() => setAsked(0), [source]);
  useEffect(() => {
    if (first) setAsked((line) => (line < first || line > last ? 0 : line));
  }, [first, last]);
  useEffect(
    () =>
      onShowCode((line) => {
        setAsked(line);
        scrollTo(line, true);
      }),
    [],
  );
  /** The innermost element that covers a line. */
  const layerAt = (line: number) =>
    ranges.filter((r) => r.first <= line && r.last >= line).at(-1)?.id ?? "";
  return (
    <ScrollArea
      viewportRef={viewport}
      horizontalScrollbar
      scrollbarLabel="Scroll code"
      horizontalScrollbarLabel="Scroll code horizontally"
      className="code"
      style={colors}
    >
      <pre aria-label={`Source of ${model.file}`}>
        {lines.map((tokens, index) => {
          const line = index + 1;
          return (
            <div
              key={index}
              data-line={line}
              data-selected={line >= first && line <= last}
              data-shown={line === asked || undefined}
              data-problem={problems.some((p) => p.line === line) || undefined}
              title={problems.find((p) => p.line === line)?.message}
              onClick={() => {
                if (getSelection()?.isCollapsed === false) return;
                setAsked(0);
                select(layerAt(line));
              }}
            >
              <Line number={line} tokens={tokens} />
            </div>
          );
        })}
      </pre>
    </ScrollArea>
  );
}
