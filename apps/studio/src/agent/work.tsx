import type { Chat, ChatTurn } from "../client";
import { useChat } from "../client/react";
import { nodesOf } from "../canvas/dom";
import { Placed } from "../canvas/placed";
import { useStudio } from "../state/store";
import { idsNow, placesNow } from "./progress";
import { useAssistant } from "./state";

/** Where the agent is at work: the layers of its newest edit, and before that those of the request. */
export function Work() {
  const chat = useAssistant((s) => s.chat);
  return chat ? <Places chat={chat} /> : null;
}
function Places({ chat }: { chat: Chat }) {
  const { turns, running } = useChat(chat);
  const asked = useAssistant((s) => s.asked);
  const file = useStudio((s) => s.model.file);
  // The IDs of the layers change with each version.
  useStudio((s) => s.model.revision);
  if (!running) return null;
  const places = placesNow(turns.at(-1) as ChatTurn);
  const ids =
    places && places.path !== file
      ? []
      : places
        ? idsNow(places.nodes, places.revision)
        : asked?.path === file
          ? idsNow(asked.ids, asked.revision)
          : [];
  return ids.flatMap((id) =>
    nodesOf(id).map((node, index) => (
      <Placed key={`${id}-${index}`} on={node} className="agent-work" />
    )),
  );
}
