import { useEffect, useMemo, useState } from "react";
import { ActivityDots, Button, ScrollArea, ValueMenu } from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { aiSessions } from "../client";
import { Glyph } from "../icons";
import { nameOfLayer, useStudio } from "../state/store";
import { useDisconnected } from "../toolbar/connection";
import { ChatComposer, Composer } from "./composer";
import { Conversation, ExternalThread, OtherTasks } from "./conversation";
import { ChatList } from "./history-list";
import { External, Setup } from "./setup";
import {
  browse,
  newChat,
  refreshChats,
  send,
  setExternal,
  useAssistant,
} from "./state";
import { suggestionsFor } from "./suggestions";
import { useTidySuggestion } from "./tidy";
import { Dock, isMine, useServer } from "./task-card";
import "./agent.css";
import "../code/code.css";

/** Ask an agent for changes, watch it work and decide about the result. */
export function ChatPanel() {
  const status = useAssistant((s) => s.status);
  const chat = useAssistant((s) => s.chat);
  const external = useAssistant((s) => s.external);
  const browsing = useAssistant((s) => s.browsing);
  const [connecting, setConnecting] = useState(false);
  const offline = useDisconnected();
  if (!status) return <p className="panel-empty">Looking for an assistant…</p>;
  const { available } = status;
  return (
    <div className="assistant">
      <Bar onConnect={() => setConnecting(true)} />
      {offline && (
        <p className="offline-strip" role="status">
          <ActivityDots className="working-dots" />
          Studio is disconnected. What you write here stays.
        </p>
      )}
      {connecting ? (
        <ScrollArea scrollbarLabel="Scroll setup" className="setup">
          <External status={status} onClose={() => setConnecting(false)} />
        </ScrollArea>
      ) : browsing ? (
        <ChatList />
      ) : external ? (
        <>
          <ExternalThread />
          <Dock />
          <ExternalComposer actor={external} />
        </>
      ) : chat ? (
        <>
          <Conversation key={chat.id} chat={chat} />
          <Dock />
          {available ? (
            <ChatComposer chat={chat} />
          ) : (
            <p className="composer-off">
              {status.reason}{" "}
              <button type="button" onClick={newChat}>
                Set up
              </button>
            </p>
          )}
        </>
      ) : available ? (
        <>
          <Empty />
          <Dock />
          <Composer label="New conversation" />
        </>
      ) : (
        <>
          <Setup status={status} />
          <Dock />
        </>
      )}
    </div>
  );
}

function Bar({ onConnect }: { onConnect: () => void }) {
  const chats = useAssistant((s) => s.chats);
  const chat = useAssistant((s) => s.chat);
  const external = useAssistant((s) => s.external);
  const browsing = useAssistant((s) => s.browsing);
  const status = useAssistant((s) => s.status)!;
  const server = useServer();
  const own = new Set(chats.map((c) => c.session));
  const elsewhere = (server ? aiSessions(server) : []).filter(
    (s) => !own.has(s.id),
  );
  // A session that is not in the list yet may be the one of a new chat.
  const unknown = elsewhere.map((s) => s.id).join();
  useEffect(() => {
    if (unknown) void refreshChats();
  }, [unknown]);
  const title = chats.find((c) => c.id === chat?.id)?.title;
  const names = elsewhere.map((s) => s.label);
  return (
    <header className="assistant-bar">
      {(elsewhere.length > 0 || external) && (
        <div className="agent-menu">
          <ValueMenu
            label="Agent"
            minMenuWidth={200}
            value={external}
            options={[
              { value: "", label: "Studio chat" },
              ...elsewhere.map((s, i) => ({
                value: s.id,
                label:
                  names.indexOf(s.label) === i
                    ? s.label
                    : `${s.label} ${i + 1}`,
              })),
              ...(external && !elsewhere.some((s) => s.id === external)
                ? [{ value: external, label: "Disconnected agent" }]
                : []),
            ]}
            choose={async (id) => setExternal(id)}
          />
        </div>
      )}
      {!external && (chats.length > 0 || status.available) && (
        <>
          <h3 title={title}>
            {browsing
              ? "Conversations"
              : chat
                ? (title ?? "Conversation")
                : "New chat"}
          </h3>
          {status.available && (
            <Button
              type="button"
              className="icon-button"
              aria-label="Connect an external agent"
              title="Connect an external agent"
              onClick={onConnect}
            >
              <Glyph name="LinkButton" size={14} />
            </Button>
          )}
          <Button
            type="button"
            className="icon-button"
            aria-label="Conversations"
            title="Earlier conversations"
            aria-pressed={browsing}
            onClick={() => browse(!browsing)}
          >
            <Glyph name="chats" size={14} />
          </Button>
          <Button
            type="button"
            className="icon-button"
            aria-label="New chat"
            title="New chat"
            disabled={!chat && !browsing}
            onClick={newChat}
          >
            <AddIcon />
          </Button>
        </>
      )}
    </header>
  );
}

function Empty() {
  const model = useStudio((s) => s.model);
  const selection = useStudio((s) => s.selection);
  const selected = useMemo(
    () =>
      selection.flatMap((id) => model.layers.find((l) => l.id === id) ?? []),
    [model, selection],
  );
  const last = selected.at(-1);
  const name = last && nameOfLayer(last);
  const tidy = useTidySuggestion(selection);
  return (
    <ScrollArea scrollbarLabel="Scroll suggestions" className="thread">
      <div className="empty">
        <h3>What should change?</h3>
        <p>
          {selected.length > 1
            ? `Say it in your own words. “These” means the ${selected.length} selected elements.`
            : name
              ? `Say it in your own words. “This” means the selected ${name}.`
              : "Say it in your own words. Select an element first to talk about “this”."}{" "}
          You see each change on the canvas and decide whether to keep it.
        </p>
        <ul aria-label="Suggestions">
          {[...suggestionsFor(selected), ...tidy].map(({ text, glyph }) => (
            <li key={text}>
              <Button
                type="button"
                variant="outline"
                onClick={() => send(text)}
              >
                <Glyph name={glyph} size={14} />
                {text}
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <OtherTasks known={[]} />
    </ScrollArea>
  );
}

function ExternalComposer({ actor }: { actor: string }) {
  const server = useServer();
  const session = server && aiSessions(server).find((s) => s.id === actor);
  const task = session?.task;
  // What waits for this person can be asked about again.
  const goesOn = !!task && task.state === "submitted" && isMine(task);
  return (
    <Composer
      label="Request for the external agent"
      goesOn={goesOn}
      byHand={goesOn ? task.byHand.done.length : 0}
      disabled={
        !session
          ? "This agent is not connected any more."
          : task && !goesOn
            ? "This agent still has a request."
            : undefined
      }
    />
  );
}
