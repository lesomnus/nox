import { useRef, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Comment,
  CommentActions,
  CommentComposer,
  CommentDateDivider,
  CommentFormatToolbar,
  CommentReactions,
  CommentThread,
  Mention,
  ReactionPicker,
} from "@lesomnus/nox";

const meta = {
  title: "Components/Comment",
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Compose a discussion from individual comments, replies, reactions and an optional editor. The app owns the messages and permissions.",
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Discussion: Story = {
  render: function Discussion() {
    const [mine, setMine] = useState<string[]>([]);
    const [expanded, setExpanded] = useState(false);
    const [replies, setReplies] = useState([
      "Yes, the chart now includes today's numbers.",
    ]);
    const [writing, setWriting] = useState(false);
    const [draft, setDraft] = useState("");
    const input = useRef<HTMLTextAreaElement>(null);
    const reactions: Record<string, number> = { "👍": 2 };
    for (const key of mine) reactions[key] = (reactions[key] ?? 0) + 1;
    const toggle = (key: string) =>
      setMine((current) =>
        current.includes(key)
          ? current.filter((item) => item !== key)
          : [...current, key],
      );
    return (
      <div style={{ width: "min(420px, 85vw)" }}>
        <CommentDateDivider value="2026-06-04T09:00:00" />
        <Comment
          author="Mina"
          avatar={
            <span
              aria-hidden
              style={{
                display: "grid",
                placeItems: "center",
                height: "100%",
                borderRadius: "50%",
                background: "var(--ui-shade-54)",
              }}
            >
              M
            </span>
          }
          metadata={<time dateTime="2026-06-04T09:00:00">09:00</time>}
          actions={
            <CommentActions>
              <ReactionPicker
                choices={["👍", "🎉", "❤️"]}
                myReactions={mine}
                onToggle={toggle}
              />
              <Button
                aria-label="Reply"
                onClick={() => {
                  setExpanded(true);
                  setWriting(true);
                  input.current?.focus();
                }}
              >
                ↩
              </Button>
            </CommentActions>
          }
          reactions={
            <CommentReactions
              reactions={reactions}
              myReactions={mine}
              onToggle={toggle}
            />
          }
        >
          <Mention>@Alex</Mention> Is the dashboard ready to share?
        </Comment>
        <CommentThread
          count={replies.length}
          expanded={expanded}
          onExpandedChange={setExpanded}
        >
          {replies.map((reply, index) => (
            <Comment
              key={index}
              author={index ? "You" : "Alex"}
              replyTo={<Mention>@Mina</Mention>}
            >
              {reply}
            </Comment>
          ))}
          {writing && (
            <CommentComposer
              autoFocus
              label="Write a reply"
              submitLabel="Send reply"
              inputProps={{ ref: input }}
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onSubmit={(value) => {
                setReplies((items) => [...items, value.trim()]);
                setDraft("");
                setWriting(false);
              }}
              onCancel={() => setWriting(false)}
              toolbar={
                <CommentFormatToolbar
                  items={[
                    { label: "Bold", value: "**", icon: <strong>B</strong> },
                    { label: "Italic", value: "_", icon: <em>I</em> },
                  ]}
                  onSelect={(mark) => {
                    const field = input.current!;
                    const { selectionStart: start, selectionEnd: end } = field;
                    field.setRangeText(mark + draft.slice(start, end) + mark);
                    field.setSelectionRange(
                      start + mark.length,
                      end + mark.length,
                    );
                    setDraft(field.value);
                    field.focus();
                  }}
                />
              }
            />
          )}
        </CommentThread>
      </div>
    );
  },
};
