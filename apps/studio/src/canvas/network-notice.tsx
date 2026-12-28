import { useEffect, useState } from "react";
import { Button, Checkbox, CopyButton } from "@lesomnus/nox";
import { NETWORK_NAMES } from "../agent/reach-words";
import { readHost } from "../client/host-name";
import { companionsOf, reaches, type NetworkRequest } from "../client/network";
import { Glyph } from "../icons";
import { useApp } from "../state/app";
import { useBlocked } from "../state/blocked";
import {
  answeredNotice,
  askNetwork,
  confirmNetwork,
  createConfig,
  forgetNetwork,
  keepBlocked,
  useAssistantRan,
  useNetworkState,
  type NetworkChange,
} from "../state/network";

/** As it is written, and what a person could take it for. It comes from the frame, so it is text. */
export function HostName({
  host,
  explained = true,
}: {
  host: string;
  /** Also says what it is, if it is not the name of a website. */
  explained?: boolean;
}) {
  const { raw, letters, about } = readHost(host);
  return (
    <>
      <code>{letters ?? raw}</code>
      {letters && (
        <>
          {" "}
          (<code>{raw}</code>)
        </>
      )}
      {explained && about && <small>{about}</small>}
    </>
  );
}

const ARM_MS = 500;
/**
 * Whether the buttons can be used. The screen decides when it asks, so a press that was meant for
 * something else must not land on them.
 */
function useArmed(what: string) {
  const [armed, setArmed] = useState<string>();
  useEffect(() => {
    const timer = setTimeout(() => setArmed(what), ARM_MS);
    return () => clearTimeout(timer);
  }, [what]);
  return armed === what;
}

const nameOf = (request: NetworkRequest) =>
  "allow" in request
    ? `Allow ${request.allow.join(", ")}`
    : `Change to “${NETWORK_NAMES[request.mode].replace("Network: ", "")}”`;

/** What the assistant has to do with it, for a person who is about to open something. */
function Assistant() {
  const ran = useAssistantRan();
  if (!ran) return null;
  return (
    <p className="network-assistant">
      <Glyph name="alert" size={14} />
      <span>
        {ran === "ran"
          ? "This request comes after code by the assistant was run."
          : "Code by the assistant waits for your answer. This request can have to do with it."}
      </span>
    </p>
  );
}

function Change({ change }: { change: NetworkChange }) {
  const { request, confirm, busy, answer, error } = change;
  const armed = useArmed(confirm ? "confirm" : "");
  if (confirm)
    return (
      <>
        <strong>{nameOf(request)}?</strong>
        <Assistant />
        <p>
          Code that you did not write could ask for this. The screen can then
          send there whatever it shows and reads.
        </p>
        <div className="network-actions">
          <Button type="button" disabled={!armed} onClick={confirmNetwork}>
            {"allow" in request ? "Allow anyway" : "Change anyway"}
          </Button>
          <Button type="button" variant="outline" onClick={forgetNetwork}>
            Go back
          </Button>
        </div>
      </>
    );
  if (error)
    return (
      <>
        <strong>The network of the screen is as before</strong>
        <p>{error}</p>
        <div className="network-actions">
          <Button type="button" variant="outline" onClick={forgetNetwork}>
            Close
          </Button>
        </div>
      </>
    );
  if (!answer)
    return <strong>{busy ? "Changing the network of the screen…" : ""}</strong>;
  const { state, code } = answer;
  return (
    <>
      <strong>
        {state === "missing"
          ? "This project has no configuration of Studio yet"
          : state === "environment"
            ? "The terminal decides about the network of the screen"
            : `Write this into ${answer.file}`}
      </strong>
      <p>
        {state === "missing"
          ? `Studio can create ${answer.file}, which everybody who works on the project then has:`
          : state === "environment"
            ? "Studio was started with variables that win over the configuration. Start it again with:"
            : `Studio does not edit the file, because ${answer.why}. It takes the change over as soon as you save it:`}
      </p>
      <pre>
        <code>{code}</code>
      </pre>
      <div className="network-actions">
        {state === "missing" && (
          <Button type="button" onClick={createConfig}>
            Create {answer.file}
          </Button>
        )}
        <CopyButton value={code} variant="outline" />
        <Button type="button" variant="outline" onClick={forgetNetwork}>
          Close
        </Button>
      </div>
    </>
  );
}

const DOCS =
  "https://github.com/lesomnus/nox/blob/main/apps/studio/docs/guide.md#when-the-screen-tries-to-reach-another-computer";

/** For whoever had a Studio that let the screens go anywhere. */
function News() {
  const { usualNetwork } = useApp();
  const { told } = useNetworkState();
  if (told || !usualNetwork) return null;
  return (
    <p>
      Studio now keeps screens from reaching other hosts unless you allow them.{" "}
      <a href={DOCS} target="_blank" rel="noopener noreferrer">
        How this works
      </a>
    </p>
  );
}

function Hosts({ blocked }: { blocked: readonly string[] }) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const { network, listedHosts = [] } = useApp();
  const { kept } = useNetworkState();
  const neededBy = companionsOf(blocked);
  // The next notice would ask for them. They are offered here, and nothing more.
  const companions = [...neededBy.keys()].filter(
    (host) =>
      !blocked.includes(host) &&
      !kept.includes(host) &&
      !(network && reaches(network, host)),
  );
  const hosts = [...blocked, ...companions];
  const armed = useArmed(hosts.join(" "));
  const several = hosts.length > 1;
  const allowed = several ? hosts.filter((h) => ticked.has(h)) : hosts;
  const also =
    network?.mode === "same-origin"
      ? listedHosts.filter((h) => !hosts.includes(h))
      : [];
  return (
    <>
      <strong>
        The screen tried to reach{" "}
        {blocked.length > 1 ? (
          `${blocked.length} hosts`
        ) : (
          <HostName host={blocked[0]} />
        )}
      </strong>
      <News />
      <Assistant />
      {several && (
        <ul aria-label="Blocked hosts">
          {hosts.map((host) => (
            <li key={host}>
              <label>
                <Checkbox
                  checked={ticked.has(host)}
                  onChange={({ target }) => {
                    const next = new Set(ticked);
                    if (target.checked) next.add(host);
                    else next.delete(host);
                    setTicked(next);
                  }}
                />
                <span>
                  <HostName host={host} />
                  {neededBy.has(host) && (
                    <small>needed by {neededBy.get(host)}</small>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p>
        The network policy blocks {several ? "them" : "it"}. What you allow is
        written into the configuration of the project
        {several && ", and hosts without a tick stay blocked"}.
        {also.length > 0 &&
          ` That also opens ${also.join(", ")}, which it lists already.`}
      </p>
      <div className="network-actions">
        <Button
          type="button"
          disabled={!armed || !allowed.length}
          onClick={() => {
            answeredNotice();
            const rest = hosts.filter((h) => !allowed.includes(h));
            askNetwork({ allow: [...allowed] }, rest);
          }}
        >
          {!several
            ? "Allow this host"
            : allowed.length
              ? `Allow ${allowed.length} of ${hosts.length}`
              : "Tick what to allow"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!armed}
          onClick={() => {
            answeredNotice();
            keepBlocked(hosts);
          }}
        >
          {several ? "Keep all blocked" : "Keep blocked"}
        </Button>
      </div>
    </>
  );
}

/** Asks about the hosts that the policy kept the screen from, and finishes what was answered. */
export function NetworkNotice() {
  const { kept, change } = useNetworkState();
  const hosts = useBlocked().flatMap(({ host }) =>
    host && !kept.includes(host) ? [host] : [],
  );
  if (!change && !hosts.length) return null;
  return (
    <div
      className="away-notice network-notice"
      role="status"
      aria-label="Network of the screen"
    >
      <Glyph name="lock" />
      <div>
        {change ? <Change change={change} /> : <Hosts blocked={hosts} />}
      </div>
    </div>
  );
}
