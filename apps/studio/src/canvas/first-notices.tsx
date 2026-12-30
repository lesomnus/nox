import { useEffect, type ReactNode } from "react";
import { Button } from "@lesomnus/nox";
import {
  placeIn,
  whatCounts,
  type ConfigProblem,
} from "../client/config-problem";
import { Glyph, type GlyphName } from "../icons";
import { useAroundNotice } from "../state/around";
import {
  readConfigNotice,
  showNotices,
  useConfigNotice,
  useNoticesOpen,
} from "../state/notices";
import { useStudio } from "../state/store";
import { AroundNotice } from "./around-notice";
import { NetworkNotice, useNetworkNotice } from "./network-notice";

type Notice = {
  label: string;
  icon: GlyphName;
  /** For the bar, as long as it is closed. */
  title: ReactNode;
  body: ReactNode;
};

function ConfigNotice({ problem }: { problem: ConfigProblem }) {
  return (
    <>
      <strong>{problem.file} has a mistake</strong>
      <p>
        <code>
          {placeIn(problem)}: {problem.message}
        </code>
      </p>
      <p>
        {whatCounts(problem)} It reads the file again as soon as you save it.
      </p>
      <div className="network-actions">
        <Button
          type="button"
          variant="outline"
          onClick={() => readConfigNotice(problem)}
        >
          Not now
        </Button>
      </div>
    </>
  );
}

/**
 * What there is to know about the project before one starts, in one line. Opened, it still leaves
 * the middle of the canvas free.
 */
export function FirstNotices() {
  const problem = useConfigNotice();
  const network = useNetworkNotice();
  const around = useAroundNotice();
  const open = useNoticesOpen();
  const file = useStudio((s) => s.model.file);
  const notices: Notice[] = [
    ...(problem
      ? [
          {
            label: "Settings of Studio",
            icon: "alert" as const,
            title: `${problem.file} has a mistake`,
            body: <ConfigNotice problem={problem} />,
          },
        ]
      : []),
    ...(network
      ? [
          {
            label: "Network of the screen",
            icon: "lock" as const,
            title: network,
            body: <NetworkNotice />,
          },
        ]
      : []),
    ...(around
      ? [
          {
            label: "What the app has around the screen",
            icon: "alert" as const,
            title: "The screen can look different than in the app",
            body: <AroundNotice around={around} />,
          },
        ]
      : []),
  ];
  const { length } = notices;
  // The next ones, and those of another screen, start closed.
  useEffect(() => showNotices(false), [file]);
  useEffect(() => {
    if (!length) showNotices(false);
  }, [length]);
  if (!length) return null;
  const [first] = notices;
  return (
    <section className="first-notices" aria-label="Notices">
      <button
        type="button"
        data-nox-focus-ring="inset"
        aria-expanded={open}
        onClick={() => showNotices(!open)}
      >
        <Glyph name={open ? "alert" : first.icon} size={14} />
        <span role="status">
          {open ? "Notices" : first.title}
          {!open && length > 1 && (
            <b>{`· ${length - 1} more ${length > 2 ? "notices" : "notice"}`}</b>
          )}
        </span>
        <small>{open ? "Close" : "Show"}</small>
      </button>
      {open && (
        <ul>
          {notices.map(({ label, icon, body }) => (
            <li key={label} role="group" aria-label={label}>
              <Glyph name={icon} />
              <div>{body}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
