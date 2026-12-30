import { useEffect, useId, useState } from "react";
import { Button } from "@lesomnus/nox";
import { changeLines, type ChangeSummary } from "../client";
import { useCodeColors } from "../code/colors";
import { Glyph } from "../icons";
import { nameOf } from "../state/store";
import type { ChangeWords } from "./change-words";
import { DiffDialog, DiffTable } from "./diff-view";

export type FileChange = {
  path: string;
  changes: ChangeSummary | null;
  /** What is different, for a file without parts that have a name. */
  words?: readonly string[];
  /** The changes that have marks. Without them, it only tells how many elements differ. */
  layers?: readonly ChangeWords[];
};
export type FileText = { path: string; before: string; after: string };

/** So many are named before the rest is counted. */
const NAMED = 8;
const signs = { added: "+", modified: "~", removed: "−" };

/** What changed, by file and by part of the file, and the code for those who want it. */
export function Changes({
  files,
  version,
  read,
  show,
  drawn,
}: {
  files: FileChange[];
  /** Changes when `read` would return something else. */
  version: string | number;
  read: () => Promise<FileText[]>;
  /** Selects what changed in a file on the canvas, where that is possible. */
  show?: (path: string) => (() => void) | undefined;
  /** The canvas shows the version with the changes. */
  drawn?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const [large, setLarge] = useState(false);
  const { texts, problem } = useTexts(shown || large, version, read);
  const colors = useCodeColors();
  const id = useId();
  return (
    <div className="changes">
      <ul>
        {files.map(({ path, changes, words, layers }) => {
          const select = show?.(path);
          const count = layers ? 0 : changes?.jsxNodesChanged;
          const named =
            layers && layers.length > NAMED + 1
              ? layers.slice(0, NAMED)
              : (layers ?? []);
          const more = (layers?.length ?? 0) - named.length;
          return (
            <li key={path}>
              <h4 title={path}>
                <Glyph name="code" size={14} />
                <span>{nameOf(path)}</span>
                {!!layers?.length && (
                  <small>
                    {layers.length === 1
                      ? "1 change"
                      : `${layers.length} changes`}
                  </small>
                )}
                {!!count && (
                  <small>
                    {count === 1 ? "1 element" : `${count} elements`}
                  </small>
                )}
              </h4>
              <ul>
                {/* The words tell each rule with where it counts, and its name alone does not. */}
                {(changes && !words?.length ? changeLines(changes) : []).map(
                  ({ kind, text, layout }) => (
                    <li key={text} data-kind={kind}>
                      <span aria-hidden="true">{signs[kind]}</span>
                      {layout && select ? (
                        <button
                          type="button"
                          data-nox-focus-ring=""
                          title="Select it on the canvas"
                          onClick={select}
                        >
                          {text}
                        </button>
                      ) : (
                        text
                      )}
                    </li>
                  ),
                )}
                {named.map(({ kind, text }, i) => (
                  <li key={`layer ${i}`} data-kind={kind}>
                    <span aria-hidden="true">{signs[kind]}</span>
                    {text}
                  </li>
                ))}
                {more > 0 && <li>{more} more on the canvas</li>}
                {words?.map((text) => (
                  <li key={text} data-kind="modified">
                    <span aria-hidden="true">{signs.modified}</span>
                    {text}
                  </li>
                ))}
                {!changes && !words?.length && (
                  <li>Changed the text of the file</li>
                )}
              </ul>
            </li>
          );
        })}
      </ul>
      <div className="changes-tools">
        <Button
          type="button"
          className="changes-code"
          aria-expanded={shown}
          aria-controls={id}
          onClick={() => setShown(!shown)}
        >
          <Glyph name="chevron" size={12} />
          {shown ? "Hide code" : "Show code"}
        </Button>
        <Button
          type="button"
          className="changes-code"
          title="Compare the whole width of the window"
          onClick={() => setLarge(true)}
        >
          <Glyph name="expand" size={12} />
          Compare
        </Button>
      </div>
      <div id={id} hidden={!shown}>
        {problem && <p className="card-problem">{problem}</p>}
        {shown &&
          texts?.map((text) => (
            <figure key={text.path} className="diff" style={colors}>
              {files.length > 1 && <figcaption>{text.path}</figcaption>}
              <div className="diff-scroll" tabIndex={0}>
                <DiffTable {...text} style="unified" />
              </div>
            </figure>
          ))}
      </div>
      <DiffDialog
        open={large}
        onClose={() => setLarge(false)}
        texts={texts}
        problem={problem}
        drawn={drawn}
      />
    </div>
  );
}

/** Both versions of the changed files, once somebody wants to see them. */
export function useTexts(
  wanted: boolean,
  version: string | number,
  read: () => Promise<FileText[]>,
) {
  const [texts, setTexts] = useState<FileText[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    read().then(
      (texts) => {
        if (!active) return;
        setTexts(texts.filter((t) => t.before !== t.after));
        setProblem(undefined);
      },
      (e: Error) => active && setProblem(e.message),
    );
    return () => void (active = false);
    // `read` is a new function each time, and `version` tells when it matters.
  }, [version, wanted]);
  return { texts, problem };
}
