import { useEffect, useState } from "react";
import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { componentNamed, titleOf, usesIn } from "../state/component";
import { leaveComponent } from "../state/screens";
import { isInside, nameOf, useStudio, wholeModel } from "../state/store";
import "./component-path.css";

type Use = { path: string; count: number };
/** The files besides the open one that use a component. */
function useOthers(file: string, exports: string) {
  const [found, setFound] = useState<{ of: string; uses: Use[] }>();
  const of = `${file}#${exports}`;
  useEffect(() => {
    if (!exports) return setFound({ of, uses: [] });
    let active = true;
    const query = new URLSearchParams([
      ["path", file],
      ...exports.split(" ").map((name) => ["export", name]),
    ]);
    const look = () =>
      fetch(`/__nox/component?${query}`)
        .then((answer) => (answer.ok ? answer.json() : undefined))
        .then((now?: { uses: Use[] }) => {
          if (active && now) setFound({ of, uses: now.uses });
        })
        .catch(() => {});
    void look();
    // Files change outside of Studio, and nothing tells about those that nobody opened.
    window.addEventListener("focus", look);
    return () => {
      active = false;
      window.removeEventListener("focus", look);
    };
  }, [file, exports]);
  return found?.of === of ? found.uses : undefined;
}

/** What is open by itself, the way back to the screen, and where else a change shows. */
export function ComponentPath() {
  const inside = useStudio(isInside);
  const name = useStudio((s) => s.component);
  return inside ? <Path name={name} /> : null;
}
function Path({ name }: { name: string | undefined }) {
  const file = useStudio((s) => s.model.file);
  const trail = useStudio((s) => s.trail);
  // Another version can have other uses.
  useStudio((s) => s.model);
  const model = wholeModel();
  const component = componentNamed(model, name);
  const others = useOthers(
    file,
    name === undefined ? "default" : (component?.exports?.join(" ") ?? ""),
  );
  const own = component ? usesIn(model.layers, component) : 0;
  const count = others && others.reduce((sum, u) => sum + u.count, own);
  const where = [
    ...(own ? [{ path: file, count: own }] : []),
    ...(others ?? []),
  ].map((u) => `${u.path}${u.count > 1 ? ` ×${u.count}` : ""}`);
  return (
    <nav className="component-path" aria-label="Open component">
      <ol>
        {trail.map((stop, index) => (
          <li key={index}>
            <button
              type="button"
              data-nox-focus-ring=""
              title={`Back to ${stop.component ?? nameOf(stop.file)}`}
              onClick={() => void leaveComponent(index)}
            >
              {titleOf(stop.file, stop.component)}
            </button>
          </li>
        ))}
        <li aria-current="page">{titleOf(file, name)}</li>
      </ol>
      {name !== undefined && !component ? (
        <small>It is not in {nameOf(file)} any more.</small>
      ) : (
        count !== undefined && (
          <small title={where.join("\n")}>
            {count === 0
              ? "No use found"
              : `Used in ${count} ${count === 1 ? "place" : "places"}`}
          </small>
        )
      )}
      <Button
        type="button"
        className="icon-button"
        aria-label="Close component"
        title="Back (Esc)"
        onClick={() => void leaveComponent()}
      >
        <CloseIcon size={12} />
      </Button>
    </nav>
  );
}
