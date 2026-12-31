# Alert

A message in the page about what is around it.

```tsx
<Alert
  tone="danger"
  title="The payment failed"
  actions={
    <Button type="button" variant="outline" onClick={update}>
      Update card
    </Button>
  }
  onDismiss={() => setFailed(false)}
>
  The bank rejected the card ending in 4242.
</Alert>
```

- `tone`: `info` (default), `success`, `warning`, `danger` or `neutral`. It chooses the
  color and the icon, which `neutral` has none of. `icon` replaces the icon, and `null` leaves it out.
- `title` and `children` are both optional. Use only one for a short message.
- `actions` go below the text when there is no room beside it.
- `onDismiss` adds a button that closes the message. The app removes the alert, and
  decides where the focus goes if it was in it. `dismissLabel` names the button.

## Screen readers

`warning` and `danger` have `role="alert"`, which interrupts. `info` `success` and
`neutral` have `role="status"`, which waits. Both are read when the alert appears while the page is
open. For a message that is there from the start and is not urgent pass `role="note"`.

## Alert or something else

| You need                                   | Use                                          |
| ------------------------------------------ | -------------------------------------------- |
| An action failed, with a retry             | [`ActionError`](handler-failures.md)         |
| One field is wrong                         | A message at the [`FormField`](form.md)      |
| A question that has to be answered         | [`Dialog`](dialog.md)                        |
| The state of one record                    | [`Badge`](badge.md)                          |
| Something that just happened               | [`useToast`](toast.md), which goes by itself |
| Notices that queue in a corner of the page | [`CardStack`](card-stack.md)                 |
