# Comment components

Choose the pieces that fit your page. The [interactive discussion](https://lesomnus.github.io/nox/iframe.html?id=components-comment--discussion&viewMode=story) combines all nine in a local example. You can also use the composer or the reaction picker by itself.

## Render a message

`Comment` renders an article. A string author names the article for screen readers. For a custom author element, supply an accessible name with `aria-label`. The app supplies the body, avatar, timestamps and actions.

```tsx
import { useState } from "react";
import {
  Comment,
  CommentActions,
  CommentReactions,
  Mention,
  ReactionPicker,
} from "@lesomnus/nox";

function ReviewNote() {
  const [mine, setMine] = useState<string[]>([]);
  function toggle(key: string) {
    setMine((keys) =>
      keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key],
    );
  }
  const counts: Record<string, number> = { "👍": 2 };
  for (const key of mine) counts[key] = (counts[key] ?? 0) + 1;
  return (
    <Comment
      author="Mina"
      actions={
        <CommentActions>
          <ReactionPicker
            choices={["👍", "🎉"]}
            myReactions={mine}
            onToggle={toggle}
          />
        </CommentActions>
      }
      reactions={
        <CommentReactions
          reactions={counts}
          myReactions={mine}
          onToggle={toggle}
        />
      }
    >
      <Mention>@Alex</Mention> Can you review the chart?
    </Comment>
  );
}
```

`CommentActions` reveals its buttons on hover or keyboard focus. Touch users open the actions with the more button. Reaction pills stay visible below the text. Both controls accept the same selected keys and callback. A Flux message's `reactions` and `myReactions` fields fit these props directly. Pass the permitted keys to `choices` and handle changes in the app. NoX has no Flux dependency.

## Group replies and dates

Place `CommentThread` immediately after its parent `Comment` for the connector. The app controls `expanded` and can fetch a page of replies when the thread opens. Collapsing unmounts the children. Keep drafts in a parent if you want to preserve them.

```tsx
<>
  <CommentDateDivider value={message.ts} previous={previous?.ts} />
  <Comment author={message.author}>{message.body}</Comment>
  <CommentThread
    count={message.replyCount}
    expanded={expanded}
    onExpandedChange={setExpanded}
  >
    {replies.map((reply) => (
      <Comment
        key={reply.id}
        author={reply.author}
        replyTo={<Mention>@{message.author}</Mention>}
      >
        {reply.body}
      </Comment>
    ))}
  </CommentThread>
</>
```

`CommentDateDivider` accepts dates, date strings or millisecond timestamps. It compares local calendar days. Omit `previous` to always show the date. Use children for custom text or let the component format the date with the UI locale.

## Compose or edit

```tsx
<CommentComposer
  label="Write a reply"
  submitLabel="Reply"
  value={draft}
  onChange={(event) => setDraft(event.currentTarget.value)}
  onSubmit={sendReply}
  busy={sending}
  onCancel={closeEditor}
  toolbar={
    <CommentFormatToolbar
      items={[
        { value: "**", label: "Bold", icon: <strong>B</strong> },
        { value: "_", label: "Italic", icon: <em>I</em> },
      ]}
      onSelect={wrapSelection}
      disabled={sending}
    />
  }
/>
```

The textarea grows as you type. Enter inserts a newline. Ctrl+Enter and ⌘+Enter submit the original string. Whitespace alone cannot be submitted. The app decides when to clear the draft. Providing `onCancel` adds a cancel button and enables Escape. `CommentFormatToolbar` supports arrow keys, Home and End. The app supplies the formatting commands.

Use `inputProps` for a textarea ref, ARIA attributes or keyboard handling. A mention menu can use `suggestions` and call `preventDefault()` on a handled key before the editor runs its shortcuts. The `status` slot sits next to the send button.

For syntax highlighting, `decorate` can return a fresh `DocumentFragment` that mirrors the textarea text and preserves its glyph widths. Build the fragment from text nodes and trusted elements. Apply `mentionClassName` to a span for the same chip as `Mention`. Returning `undefined` uses the plain textarea.

The layout inherits `--ui-comment-avatar-size` and `--ui-comment-gap`. Use `UIProvider` for localized controls.
