import { useEffect, useRef, useState } from "react";
import { Switch, ValueMenu } from "@lesomnus/nox";
import { exampleOf, isAddressHere, paramsOf } from "../client/place";
import { routeFor, useRoutes } from "../state/routes";
import { goToPlace } from "../state/screens";
import {
  isInside,
  nameOf,
  setState,
  shownPreview,
  useStudio,
} from "../state/store";
import { Row } from "./fields";

/** Where in the app the canvas shows the screen, as the address bar of a browser does. */
export function Place() {
  const file = useStudio((s) => s.model.file);
  const place = useStudio((s) => s.place);
  const chosen = useStudio((s) => s.address);
  const shell = useStudio((s) => s.shell);
  const hasShell = useStudio((s) => s.hasShell);
  const component = useStudio(isInside);
  const state = useStudio(shownPreview);
  const routes = useRoutes(!component) ?? [];
  const own = routes.filter((r) => r.file === file && !r.guessed);
  const now = place?.path ?? "/";
  const [text, setText] = useState(now);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setText(now);
    setProblem(undefined);
  }, [now, file]);
  if (component || (!own.length && !hasShell && now === "/" && !chosen))
    return null;
  const fixed = state?.address !== undefined;
  const go = () => {
    const typed = text.trim();
    if (typed === now) return setProblem(undefined);
    if (!typed) return void goToPlace(file, undefined);
    if (!isAddressHere(typed))
      return setProblem("An address of the app begins with a slash.");
    // Another address can be another page.
    const target = own.some((r) => r === routeFor(routes, typed))
      ? file
      : (routeFor(routes, typed)?.file ?? file);
    void goToPlace(target, typed);
  };
  const values = place?.route ? paramsOf(place.route, now) : {};
  const names = Object.keys(values);
  return (
    <section className="inspector-section" aria-label="Address">
      <h3>Address</h3>
      {own.length > 1 && (
        <Row label="Page">
          <ValueMenu
            label="Page"
            value={place?.route ?? ""}
            options={own.map(({ path, name }) => ({
              value: path,
              label: name ?? nameOf(file),
              description: path,
            }))}
            choose={(path) => void goToPlace(file, exampleOf(path))}
          />
        </Row>
      )}
      <input
        ref={field}
        className="place-address"
        aria-label="Address of the screen"
        aria-invalid={!!problem || undefined}
        spellCheck={false}
        disabled={fixed}
        value={text}
        data-idle={text === now}
        onChange={(e) => setText(e.target.value)}
        onBlur={go}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) go();
          if (e.key === "Escape") {
            setText(now);
            setProblem(undefined);
          }
        }}
      />
      {hasShell && (
        <div className="place-shell">
          <span aria-hidden onClick={() => setState({ shell: !shell })}>
            With the app around it
          </span>
          <Switch
            label="With the app around it"
            checked={shell}
            onChange={(shell) => setState({ shell })}
          />
        </div>
      )}
      {problem ? (
        <p className="inspector-hint" role="alert">
          {problem}
        </p>
      ) : (
        <p className="inspector-hint">
          {fixed
            ? `The preview state “${state.name}” has this address.`
            : names.length
              ? `The app shows this page at ${place!.route}. Put a value that exists in the place of ${names.map((n) => `:${n}`).join(" and ")}.`
              : "What the router of the app sees on the canvas. It never gets into the file."}
        </p>
      )}
    </section>
  );
}
