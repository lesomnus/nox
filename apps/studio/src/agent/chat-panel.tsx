import { useEffect, useState } from "react";
import { ActionMenu, Button, ScrollArea, ValueMenu } from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { aiSessions } from "../client";
import { Glyph } from "../icons";
import { layerById, useStudio } from "../state/store";
import { ChatComposer, Composer } from "./composer";
import { Conversation, ExternalThread, OtherTasks } from "./conversation";
import { External, Setup } from "./setup";
import {
  newChat,
  openChat,
  refreshChats,
  send,
  setExternal,
  useAssistant,
} from "./state";
import { useServer } from "./task-card";
import "./agent.css";
import "../code/code.css";

/** Ask an agent for changes, watch it work and decide about the result. */
export function ChatPanel() {
  const status = useAssistant((s) => s.status);
  const chat = useAssistant((s) => s.chat);
  const external = useAssistant((s) => s.external);
  const [connecting, setConnecting] = useState(false);
  if (!status) return <p className="panel-empty">Looking for an assistant…</p>;
  const { available } = status;
  return (
    <div className="assistant">
      <Bar onConnect={() => setConnecting(true)} />
      {connecting ? (
        <ScrollArea scrollbarLabel="Scroll setup" className="setup">
          <External status={status} onClose={() => setConnecting(false)} />
        </ScrollArea>
      ) : external ? (
        <>
          <ExternalThread />
          <ExternalComposer actor={external} />
        </>
      ) : chat ? (
        <>
          <Conversation key={chat.id} chat={chat} />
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
          <Composer label="New conversation" />
        </>
      ) : (
        <Setup status={status} />
      )}
    </div>
  );
}

function Bar({ onConnect }: { onConnect: () => void }) {
  const chats = useAssistant((s) => s.chats);
  const chat = useAssistant((s) => s.chat);
  const external = useAssistant((s) => s.external);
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
          <ActionMenu
            label="Conversations"
            triggerClassName="chat-title"
            triggerContent={
              <>
                <span>{chat ? (title ?? "Conversation") : "New chat"}</span>
                <Glyph name="chevron" size={12} />
              </>
            }
            groups={[
              {
                label: "Earlier",
                items: chats.map(({ id, title, running }) => ({
                  label: title,
                  checked: id === chat?.id,
                  icon: running ? <span className="running-dot" /> : undefined,
                  run: () => openChat(id),
                })),
              },
              {
                label: "More",
                items: [
                  { label: "New chat", run: newChat },
                  { label: "Connect an external agent…", run: onConnect },
                ],
              },
            ].filter((g) => g.items.length)}
          />
          <Button
            type="button"
            className="icon-button"
            aria-label="New chat"
            title="New chat"
            disabled={!chat}
            onClick={newChat}
          >
            <AddIcon />
          </Button>
        </>
      )}
    </header>
  );
}

const suggestions = [
  { text: "Add a follow button", glyph: "Button" },
  { text: "Make this section more compact", glyph: "gap" },
  { text: "Stack these fields below 480px", glyph: "Stack" },
];
function Empty() {
  const selected = useStudio((s) => layerById(s, s.selected)?.name);
  return (
    <ScrollArea scrollbarLabel="Scroll suggestions" className="thread">
      <div className="empty">
        <h3>What should change?</h3>
        <p>
          {selected
            ? `Say it in your own words. “This” means the selected ${selected}.`
            : "Say it in your own words. Select an element first to talk about “this”."}{" "}
          You see each change on the canvas and decide whether to keep it.
        </p>
        <ul>
          {suggestions.map(({ text, glyph }) => (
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
  return (
    <Composer
      label="Request for the external agent"
      disabled={
        !session
          ? "This agent is not connected any more."
          : session.task
            ? "This agent still has a request."
            : undefined
      }
    />
  );
}
