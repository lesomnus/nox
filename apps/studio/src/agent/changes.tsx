import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@lesomnus/nox";
import { changeLines, type ChangeSummary } from "../client";
import { highlightLines } from "../code/highlight";
import { useCodeColors } from "../code/colors";
import { Glyph } from "../icons";
import { nameOf } from "../state/store";
import { diffLines, hunksOf } from "./diff";

export type FileChange = { path: string; changes: ChangeSummary | null };
export type FileText = { path: string; before: string; after: string };

const signs = { added: "+", modified: "~", removed: "−" };

/** What changed, by file and by part of the file, and the code for those who want it. */
export function Changes({
  files,
  version,
  read,
}: {
  files: FileChange[];
  /** Changes when `read` would return something else. */
  version: string | number;
  read: () => Promise<FileText[]>;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <div className="changes">
      <ul>
        {files.map(({ path, changes }) => (
          <li key={path}>
            <h4 title={path}>
              <Glyph name="code" size={14} />
              <span>{nameOf(path)}</span>
              {!!changes?.jsxNodesChanged && (
                <small>
                  {changes.jsxNodesChanged === 1
                    ? "1 element"
                    : `${changes.jsxNodesChanged} elements`}
                </small>
              )}
            </h4>
            <ul>
              {(changes ? changeLines(changes) : []).map(({ kind, text }) => (
                <li key={text} data-kind={kind}>
                  <span aria-hidden="true">{signs[kind]}</span>
                  {text}
                </li>
              ))}
              {!changes && <li>Changed the text of the file</li>}
            </ul>
          </li>
        ))}
      </ul>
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
      <div id={id} hidden={!shown}>
        {shown && (
          <Diffs version={version} read={read} many={files.length > 1} />
        )}
      </div>
    </div>
  );
}

function Diffs({
  version,
  read,
  many,
}: {
  version: string | number;
  read: () => Promise<FileText[]>;
  many: boolean;
}) {
  const [texts, setTexts] = useState<FileText[]>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let active = true;
    read().then(
      (texts) => {
        if (!active) return;
        setTexts(texts.filter((t) => t.before !== t.after));
        setProblem("");
      },
      (e: Error) => active && setProblem(e.message),
    );
    return () => void (active = false);
    // `read` is a new function each time, and `version` tells when it matters.
  }, [version]);
  if (problem) return <p className="card-problem">{problem}</p>;
  return texts?.map((text) => <Diff key={text.path} {...text} titled={many} />);
}

function Diff({ path, before, after, titled }: FileText & { titled: boolean }) {
  const colors = useCodeColors();
  const hunks = useMemo(() => {
    // Colored as whole files, because a line alone does not tell what it is.
    const old = highlightLines(before);
    const now = highlightLines(after);
    return hunksOf(diffLines(before, after)).map((hunk) =>
      "skipped" in hunk
        ? hunk
        : hunk.lines.map((line) => ({
            ...line,
            tokens: line.after ? now[line.after - 1] : old[line.before! - 1],
          })),
    );
  }, [before, after]);
  return (
    <figure className="diff" style={colors}>
      {titled && <figcaption>{path}</figcaption>}
      <pre tabIndex={0} aria-label={`Changes in ${path}`}>
        <div>
          {hunks.map((hunk, index) =>
            "skipped" in hunk ? (
              <div key={index} className="diff-skipped">
                {hunk.skipped} unchanged lines
              </div>
            ) : (
              hunk.map(({ kind, tokens, before, after }) => (
                <div key={`${before}-${after}`} data-kind={kind}>
                  <span aria-hidden="true">{after ?? before}</span>
                  <b>{{ added: "+", removed: "-", same: " " }[kind]}</b>
                  <code>
                    {tokens.map((token, i) => (
                      <span key={i} data-kind={token.kind}>
                        {token.text}
                      </span>
                    ))}
                  </code>
                </div>
              ))
            ),
          )}
        </div>
      </pre>
    </figure>
  );
}
