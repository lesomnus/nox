import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogHeader,
  DialogTitle,
  SegmentedControl,
} from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { useCodeColors } from "../code/colors";
import { highlightLines } from "../code/highlight";
import { Glyph } from "../icons";
import { load, save } from "../state/persist";
import { getState, nameOf, useStudio } from "../state/store";
import { captureScreen } from "../canvas/capture";
import { pictureLater, usePictureBefore, type Picture } from "./before";
import type { FileText } from "./changes";
import { diffLines, hunksOf, pairLines, type DiffLine } from "./diff";

type Tokens = ReturnType<typeof highlightLines>[number];
export type Style = "unified" | "split";

const Code = ({ tokens }: { tokens: Tokens }) => (
  <code>
    {tokens.map((token, i) => (
      <span key={i} data-kind={token.kind}>
        {token.text}
      </span>
    ))}
  </code>
);
const changed = (line?: DiffLine) => !!line && line.kind !== "same";
/** Marks the first line of each change, which the steps go to. */
const starts = (now: boolean, before: boolean) =>
  now && !before ? "" : undefined;
const signs = { added: "+", removed: "-", same: " " };

/** The changed parts of a file with a few lines around them. */
export function DiffTable({
  path,
  before,
  after,
  style,
  first = { before: 1, after: 1 },
  target,
}: FileText & {
  style: Style;
  /** A line of the new version to show, also if it did not change. */
  target?: number;
  /** The lines of the file where these pieces of it begin. */
  first?: { before: number; after: number };
}) {
  const { hunks, tokensOf } = useMemo(() => {
    // Colored as whole files, because a line alone does not tell what it is.
    const old = highlightLines(before);
    const now = highlightLines(after);
    // What is new or gone as a whole has nothing on the other side, not an empty line.
    const lines = diffLines(before, after).filter(
      ({ kind }) =>
        !(kind === "removed" && !before) && !(kind === "added" && !after),
    );
    return {
      hunks: hunksOf(lines, 3, target),
      tokensOf: (line: DiffLine) =>
        line.after ? now[line.after - 1] : old[line.before! - 1],
    };
  }, [before, after, target]);
  const numberOf = (line: DiffLine, side: "before" | "after") =>
    line[side] && line[side] + first[side] - 1;
  const isTarget = (line: DiffLine | undefined) =>
    (!!target && line?.after === target) || undefined;
  const row = (line: DiffLine | undefined, side?: "before" | "after") => (
    <>
      <span aria-hidden="true">
        {line &&
          (side
            ? numberOf(line, side)
            : (numberOf(line, "after") ?? numberOf(line, "before")))}
      </span>
      <b>{line ? signs[line.kind] : ""}</b>
      {line ? <Code tokens={tokensOf(line)} /> : <code />}
    </>
  );
  return (
    <div
      className="diff-table"
      data-style={style}
      role="group"
      aria-label={`Changes in ${path}`}
    >
      {hunks.map((hunk, index) => {
        if ("skipped" in hunk)
          return (
            <p key={index} className="diff-skipped">
              {hunk.skipped} unchanged lines
            </p>
          );
        return (
          <div key={index} className="diff-hunk">
            {style === "unified"
              ? hunk.lines.map((line, i, all) => (
                  <div
                    key={`${line.before}-${line.after}`}
                    data-kind={line.kind}
                    data-target={isTarget(line)}
                    data-change={starts(changed(line), changed(all[i - 1]))}
                  >
                    {row(line)}
                  </div>
                ))
              : pairLines(hunk.lines).map(([old, now], i, all) => (
                  <div
                    key={i}
                    data-change={starts(
                      old !== now,
                      all[i - 1]?.[0] !== all[i - 1]?.[1],
                    )}
                  >
                    <div data-kind={old?.kind ?? "none"}>
                      {row(old, "before")}
                    </div>
                    <div
                      data-kind={now?.kind ?? "none"}
                      data-target={isTarget(now)}
                    >
                      {row(now, "after")}
                    </div>
                  </div>
                ))}
          </div>
        );
      })}
    </div>
  );
}

/** Instead of the picture of the saved file, which can only be taken without the draft. */
function NoPicture({
  path,
  revision,
  alone,
}: {
  path: string;
  revision: string;
  alone: boolean;
}) {
  const [taking, setTaking] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (!alone)
    return (
      <p className="card-line">
        The picture was not ready. It cannot be taken any more, because the
        draft changes other files as well.
      </p>
    );
  return (
    <div className="card-line" role="status">
      <p>{problem ?? "The picture was not ready."}</p>
      <Button
        type="button"
        disabled={taking}
        onClick={() => {
          setTaking(true);
          setProblem(undefined);
          pictureLater(path, revision)
            .catch((e: Error) => setProblem(e.message))
            .finally(() => setTaking(false));
        }}
      >
        {taking ? "Taking it…" : problem ? "Try again" : "Take it now"}
      </Button>
    </div>
  );
}

/** The screen before and after, as the canvas draws it. */
function Pictures({
  before,
  path,
  saved,
  alone,
}: {
  before: Picture | undefined;
  path: string;
  /** The revision of the file without the draft. */
  saved: string;
  /** Nothing else is in the draft. */
  alone: boolean;
}) {
  const revision = useStudio((s) => s.model.revision);
  const frame = before?.frame;
  const [after, setAfter] = useState<Picture>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let active = true;
    captureScreen(frame).then(
      (picture) => {
        if (!active) return;
        setAfter(picture);
        setProblem(undefined);
      },
      (e: Error) => active && setProblem(e.message),
    );
    return () => void (active = false);
  }, [frame, revision]);
  const picture = (name: string, { data, width, height }: Picture) => (
    <img
      src={`data:image/png;base64,${data}`}
      width={width}
      height={height}
      alt={`The screen ${name}`}
    />
  );
  return (
    <div className="diff-pictures">
      <figure>
        <figcaption>Before</figcaption>
        {before ? (
          picture("before", before)
        ) : (
          <NoPicture path={path} revision={saved} alone={alone} />
        )}
      </figure>
      <figure>
        <figcaption>After</figcaption>
        {after ? (
          picture("after", after)
        ) : (
          <p className="card-line">{problem ?? "…"}</p>
        )}
      </figure>
    </div>
  );
}

/** Every changed file at the width of the window, to read before saving. */
export function DiffDialog({
  open,
  onClose,
  texts,
  problem,
  drawn = false,
  target,
}: {
  open: boolean;
  onClose: () => void;
  /** Undefined while they are read. */
  texts: FileText[] | undefined;
  problem?: string;
  /** The canvas shows the version after the changes. */
  drawn?: boolean;
  /** Where to begin instead of at the top. */
  target?: { path: string; line: number };
}) {
  const [looking, setLooking] = useState(false);
  const saved = useStudio((s) => s.edit.savedRevision);
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    if (target) setChosen(target.path);
  }, [target]);
  const [style, setStyle] = useState<Style>(() =>
    load<{ style: Style }>("diff").style === "unified" ? "unified" : "split",
  );
  const [at, setAt] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const colors = useCodeColors();
  const file = texts?.find((t) => t.path === chosen) ?? texts?.[0];
  // Only the file on the canvas has pictures.
  const drawable = open && drawn && file?.path === getState().model.file;
  const before = usePictureBefore(drawable ? file.path : undefined, saved);
  const line = file && file.path === target?.path ? target.line : undefined;
  const pictures = looking && drawable && !line;
  const hunks = () => [
    ...(body.current?.querySelectorAll<HTMLElement>("[data-change]") ?? []),
  ];
  const [count, setCount] = useState(0);
  // Before anybody sees it, because the count moves the buttons next to it.
  useLayoutEffect(() => {
    const rows = hunks();
    setCount(rows.length);
    const row = body.current?.querySelector("[data-target]");
    if (!row) {
      setAt(0);
      body.current?.scrollTo({ top: 0 });
      return;
    }
    // The steps go on from the change that the line is in or after.
    const isBefore = (start: Element) =>
      start.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING ||
      start === row ||
      start.contains(row);
    setAt(Math.max(0, rows.filter(isBefore).length - 1));
    row.scrollIntoView({ block: "center" });
  }, [file, open, style, pictures, line]);
  useEffect(() => {
    hunks().forEach((row, i) => row.toggleAttribute("data-current", i === at));
  });
  const go = (step: number) => {
    const next = Math.max(0, Math.min(count - 1, at + step));
    setAt(next);
    hunks()[next]?.scrollIntoView({ block: "center" });
  };
  return (
    <Dialog open={open} onClose={onClose} className="diff-dialog">
      <DialogHeader>
        <DialogTitle>Changes</DialogTitle>
        <div className="diff-tools">
          <div className="diff-steps" hidden={pictures}>
            <Button
              type="button"
              className="icon-button"
              aria-label="Previous change"
              disabled={at === 0}
              onClick={() => go(-1)}
            >
              <Glyph name="up" size={14} />
            </Button>
            <span aria-live="polite">
              {count ? `${at + 1} of ${count}` : "No changes"}
            </span>
            <Button
              type="button"
              className="icon-button"
              aria-label="Next change"
              disabled={at >= count - 1}
              onClick={() => go(1)}
            >
              <Glyph name="down" size={14} />
            </Button>
          </div>
          <SegmentedControl
            label="Layout of the changes"
            size="compact"
            value={pictures ? "pictures" : style}
            options={[
              ...(drawable ? [{ value: "pictures", label: "Pictures" }] : []),
              { value: "split", label: "Side by side" },
              { value: "unified", label: "Unified" },
            ]}
            onChange={(value) => {
              setLooking(value === "pictures");
              if (value === "pictures") return;
              const next = value === "unified" ? "unified" : "split";
              setStyle(next);
              save("diff", { style: next });
            }}
          />
          <Button
            type="button"
            className="icon-button"
            aria-label="Close changes"
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </Button>
        </div>
      </DialogHeader>
      <DialogBody>
        <div className="diff-layout" data-several={(texts?.length ?? 0) > 1}>
          {(texts?.length ?? 0) > 1 && (
            <nav aria-label="Changed files">
              {texts!.map((text) => (
                <button
                  key={text.path}
                  type="button"
                  aria-current={text === file || undefined}
                  title={text.path}
                  onClick={() => setChosen(text.path)}
                >
                  <b>{nameOf(text.path)}</b>
                  <small>{tally(text)}</small>
                </button>
              ))}
            </nav>
          )}
          <div className="diff-body" ref={body} style={colors} tabIndex={0}>
            {problem ? (
              <p className="card-problem">{problem}</p>
            ) : file ? (
              <>
                <h3>
                  <span>{file.path}</span>
                  <small>{tally(file)}</small>
                </h3>
                {pictures ? (
                  <Pictures
                    before={before}
                    path={file.path}
                    saved={saved}
                    alone={texts?.length === 1}
                  />
                ) : (
                  <DiffTable {...file} style={style} target={line} />
                )}
              </>
            ) : (
              <p className="card-line">{texts ? "Nothing changed." : "…"}</p>
            )}
          </div>
        </div>
      </DialogBody>
    </Dialog>
  );
}
function tally({ before, after }: FileText) {
  const lines = diffLines(before, after);
  const count = (kind: DiffLine["kind"]) =>
    lines.filter((l) => l.kind === kind).length;
  return `+${count("added")} −${count("removed")}`;
}
