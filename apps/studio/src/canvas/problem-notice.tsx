import { useEffect, useState } from "react";
import { Button } from "@lesomnus/nox";
import { appInfo, useApp } from "../state/app";
import { screenOf } from "../state/component";
import { goToScreen } from "../state/screens";
import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { nameOf, setState, undo, useStudio } from "../state/store";
import { useMeasured } from "./dom";
import { drawsScreen, retry } from "./frames";
import { useProblems } from "../state/issues";

/** The properties that a screen has to have and did not get when it threw. */
function useLacking() {
  useApp();
  const file = useStudio((s) => s.model.file);
  const component = useStudio((s) => s.component);
  const given = useStudio((s) => s.given);
  if (!given || component) return [];
  return (appInfo().screenProps?.[file] ?? [])
    .filter((p) => !p.optional && !p.handler && !given.includes(p.name))
    .map((p) => p.name);
}
/** In place of an error that only says what the code did without them. */
function NeedsProps({ names }: { names: readonly string[] }) {
  const file = useStudio((s) => s.model.file);
  const model = useStudio((s) => s.model);
  const [use, setUse] = useState<string>();
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams([
      ["path", file],
      ...(screenOf(model)?.exports ?? []).map((name) => ["export", name]),
      ["near", file],
    ]);
    void fetch(`/__nox/component?${query}`)
      .then((answer) => (answer.ok ? answer.json() : { uses: [] }))
      .then(({ uses }) => active && setUse(uses[0]?.path))
      .catch(() => {});
    return () => void (active = false);
  }, [file]);
  const shown = names.slice(0, 3).join(", ");
  const more = names.length - 3;
  return (
    <div className="problem-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>{nameOf(file)} needs example properties</strong>
        <p>
          The app passes {shown}
          {more > 0 && ` and ${more} more`} to it. Alone on the canvas it gets
          nothing.
        </p>
        <div className="problem-actions">
          {use && (
            <Button
              type="button"
              variant="solid"
              title="With the data that the page has. Edit it from there"
              onClick={() => void goToScreen(use)}
            >
              Show it in {nameOf(use).replace(/\.tsx$/, "")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => setState({ dialog: "states" })}
          >
            Give examples…
          </Button>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Explains why the canvas is behind the file. The screen under it is the last good version, if there was one. */
export function ProblemNotice() {
  const problems = useProblems();
  const file = useStudio((s) => nameOf(s.model.file));
  const empty = useStudio((s) => !s.model.layers.length);
  const canUndo = useStudio((s) => s.edit.canUndo);
  const shows = useMeasured(() => (drawsScreen() ? 1 : 0));
  const lacking = useLacking();
  if (!problems.length) return null;
  const { stage } = problems[0];
  if (stage === "render" && lacking.length)
    return <NeedsProps names={lacking} />;
  const shown = problems.slice(0, 3);
  return (
    <div className="problem-notice" role="alert">
      <Glyph name="alert" />
      <div>
        <strong>
          {stage === "syntax"
            ? `${file} has a syntax error`
            : !shows
              ? "The screen does not run"
              : stage === "transform"
                ? `${file} could not be loaded`
                : "This version could not render"}
        </strong>
        <p>
          {shows
            ? "The canvas shows the last version that worked."
            : `The canvas is empty until this is fixed.${empty ? "" : " Layers and properties are those of the file."}`}
        </p>
        <ul>
          {shown.map(({ message, line }, index) => (
            <li key={index}>
              <button
                type="button"
                data-nox-focus-ring=""
                title="Show in the Code panel"
                onClick={() => showCode(line ?? 1)}
              >
                {line && <b>Line {line}</b>}
                <span>{message}</span>
              </button>
            </li>
          ))}
        </ul>
        {problems.length > shown.length && (
          <p>{problems.length - shown.length} more in Issues</p>
        )}
        {stage === "render" && (
          <div className="problem-actions">
            {canUndo && (
              <Button
                type="button"
                variant="outline"
                title="Takes back your last change of this screen"
                onClick={() => void undo()}
              >
                Undo
              </Button>
            )}
            <Button type="button" variant="outline" onClick={retry}>
              Try again
            </Button>
            <Button
              type="button"
              variant="outline"
              title="Give the screen the properties that the app passes to it"
              onClick={() => setState({ dialog: "states" })}
            >
              Preview states…
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
