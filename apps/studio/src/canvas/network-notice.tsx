import { useEffect, useState, type ReactNode } from "react";
import { Button, Checkbox, CopyButton } from "@lesomnus/nox";
import { NETWORK_NAMES } from "../agent/reach-words";
import { lossOf, wordsOf, type Wanted } from "../client/blocked-kinds";
import { readHost } from "../client/host-name";
import {
  companionsOf,
  isThisComputer,
  reaches,
  type NetworkRequest,
} from "../client/network";
import { Glyph } from "../icons";
import { useApp } from "../state/app";
import { useBlocked } from "../state/blocked";
import { showNotices } from "../state/notices";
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
      Studio now asks before a screen loads anything from elsewhere.{" "}
      <a href={DOCS} target="_blank" rel="noopener noreferrer">
        How this works
      </a>
    </p>
  );
}

type Place = Wanted & { host: string; neededBy?: string };
/** What was held back and has no answer yet, with what the next notice would ask for. */
function usePlaces(): Place[] {
  const { network } = useApp();
  const { kept } = useNetworkState();
  const blocked = useBlocked().flatMap(({ host, kinds }) =>
    host && !kept.includes(host) ? [{ host, kinds }] : [],
  );
  const neededBy = companionsOf(blocked.map(({ host }) => host));
  const known = blocked.map((place) => ({
    ...place,
    neededBy: neededBy.get(place.host),
  }));
  const more = [...neededBy].flatMap(([host, neededBy]) =>
    kept.includes(host) ||
    blocked.some((b) => b.host === host) ||
    (network && reaches(network, host))
      ? []
      : [{ host, neededBy, kinds: ["font" as const] }],
  );
  return [...known, ...more];
}

/** What the screen wanted, and from where. */
function Title({ places }: { places: readonly Place[] }) {
  const [first] = places;
  return places.length > 1 ? (
    `This screen wants to load things from ${places.length} other places`
  ) : (
    <>
      This screen wants to load {wordsOf(first) ?? "something"} from{" "}
      <HostName host={first.host} explained={false} />
    </>
  );
}
/** What is known about a place, besides its name. */
export function aboutPlace(wanted: Wanted & { host: string }) {
  const { about } = readHost(wanted.host);
  const place = isThisComputer(wanted.host) ? "on this computer" : about;
  return [wordsOf(wanted), place].filter(Boolean).join(", ");
}

function Places({ places }: { places: readonly Place[] }) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const { network, listedHosts = [] } = useApp();
  const hosts = places.map(({ host }) => host);
  const armed = useArmed(hosts.join(" "));
  const several = hosts.length > 1;
  const allowed = several ? hosts.filter((h) => ticked.has(h)) : hosts;
  const also =
    network?.mode === "same-origin"
      ? listedHosts.filter((h) => !hosts.includes(h))
      : [];
  const [first] = places;
  const about = aboutPlace({ host: first.host, kinds: [] });
  return (
    <>
      <strong>
        <Title places={places} />
      </strong>
      <News />
      <Assistant />
      {several ? (
        <ul aria-label="Places">
          {places.map((place) => (
            <li key={place.host}>
              <label>
                <Checkbox
                  checked={ticked.has(place.host)}
                  onChange={({ target }) => {
                    const next = new Set(ticked);
                    if (target.checked) next.add(place.host);
                    else next.delete(place.host);
                    setTicked(next);
                  }}
                />
                <span>
                  <HostName host={place.host} explained={false} />
                  <small>
                    {[
                      aboutPlace(place),
                      place.neededBy && `needed by ${place.neededBy}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </small>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        about && <p>It is {about}.</p>
      )}
      <p>
        If {several ? "they stay" : "it stays"} blocked, {lossOf(places)}. What
        you allow is saved in the settings of the project, for everybody who
        works on it.
        {also.length > 0 &&
          ` That also allows ${also.join(", ")}, which they list already.`}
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
            ? "Allow"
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
            showNotices(false);
          }}
        >
          {several ? "Keep all blocked" : "Keep blocked"}
        </Button>
      </div>
    </>
  );
}

/** What the bar says of it while it is closed. Nothing if there is nothing to answer. */
export function useNetworkNotice(): ReactNode {
  const { change } = useNetworkState();
  const places = usePlaces();
  if (change) return "Your answer about the network is not finished";
  return places.length ? <Title places={places} /> : undefined;
}
/** Asks about the places that the screen was kept from, and finishes what was answered. */
export function NetworkNotice() {
  const { change } = useNetworkState();
  const places = usePlaces();
  if (change) return <Change change={change} />;
  return places.length ? <Places places={places} /> : null;
}
