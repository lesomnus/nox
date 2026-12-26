import { Button, ScrollArea } from "@lesomnus/nox";
import { useEffect, useState } from "react";
import type { ChatInfo } from "../client";
import { Glyph } from "../icons";
import {
  openChat,
  refreshChats,
  removeChat,
  retitleChat,
  useAssistant,
} from "./state";

const DAY = 86_400_000;
const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", DAY],
  ["hour", 3_600_000],
  ["minute", 60_000],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeOf(at: number, now = Date.now()) {
  const passed = at - now;
  if (-passed > 7 * DAY)
    return new Date(at).toLocaleDateString("en", {
      month: "short",
      day: "numeric",
    });
  for (const [unit, size] of units)
    if (-passed >= size) return relative.format(Math.ceil(passed / size), unit);
  return "just now";
}

/** Every conversation, with what it was about and when. */
export function ChatList() {
  const chats = useAssistant((s) => s.chats);
  const current = useAssistant((s) => s.chat?.id);
  const problem = useAssistant((s) => s.problem);
  const [query, setQuery] = useState("");
  // Only the conversation that is open tells when its agent is done.
  const working = chats.some((c) => c.running);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void refreshChats(), 1000);
    return () => clearInterval(timer);
  }, [working]);
  const found = chats.filter((c) =>
    c.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="chat-list">
      {chats.length > 6 && (
        <input
          type="search"
          aria-label="Search conversations"
          placeholder="Search conversations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {problem && (
        <p className="card-problem" role="alert">
          {problem}
        </p>
      )}
      <ScrollArea scrollbarLabel="Scroll conversations">
        <ul aria-label="Conversations">
          {found.map((chat) => (
            <Row key={chat.id} chat={chat} current={chat.id === current} />
          ))}
        </ul>
        {!found.length && (
          <p className="panel-empty">
            {chats.length ? "Nothing matches." : "No conversations yet."}
          </p>
        )}
      </ScrollArea>
    </div>
  );
}

function Row({ chat, current }: { chat: ChatInfo; current: boolean }) {
  const { id, title, updatedAt, running } = chat;
  const [sure, setSure] = useState(false);
  const [draft, setDraft] = useState<string>();
  const start = () => setDraft(title);
  if (draft !== undefined) {
    const end = (save: boolean) => {
      setDraft(undefined);
      const next = draft.trim();
      if (save && next && next !== title) void retitleChat(id, next);
    };
    return (
      <li>
        <input
          className="chat-title"
          aria-label={`Title of “${title}”`}
          maxLength={80}
          value={draft}
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => end(true)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") end(true);
            else if (e.key === "Escape") {
              // It would also close the list.
              e.stopPropagation();
              end(false);
            }
          }}
        />
      </li>
    );
  }
  return (
    <li data-current={current || undefined}>
      <button
        type="button"
        data-nox-focus-ring=""
        aria-current={current || undefined}
        title={title}
        onClick={() => openChat(id)}
        onKeyDown={(e) => {
          if (e.key !== "F2") return;
          e.preventDefault();
          start();
        }}
      >
        <span>{title}</span>
        <small>
          {running && <span className="running-dot" />}
          {running ? "Working" : timeOf(updatedAt)}
        </small>
      </button>
      {!sure && (
        <Button
          type="button"
          className="icon-button"
          aria-label={`Rename “${title}”`}
          title="Rename this conversation"
          onClick={start}
        >
          <Glyph name="pencil" size={14} />
        </Button>
      )}
      {sure ? (
        <Button
          type="button"
          className="chat-delete"
          onBlur={() => setSure(false)}
          onClick={() => removeChat(id)}
          autoFocus
        >
          Delete
        </Button>
      ) : (
        <Button
          type="button"
          className="icon-button"
          aria-label={`Delete “${title}”`}
          title="Delete this conversation. Saved changes stay."
          disabled={running}
          onClick={() => setSure(true)}
        >
          <Glyph name="trash" size={14} />
        </Button>
      )}
    </li>
  );
}
