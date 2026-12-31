# Toast

A message in a corner of the window that says what just happened, and goes by itself.
Put `ToastProvider` once around the app, inside of the `UIProvider`:

```tsx
import { ToastProvider, UIProvider } from "@lesomnus/nox";

<UIProvider locale="en">
  <ToastProvider>
    <App />
  </ToastProvider>
</UIProvider>;
```

Any component below it can say something:

```tsx
const toast = useToast();

toast("Your changes are saved.", { tone: "success" });
toast("The name is taken.", { tone: "danger", title: "Could not save" });
toast("Invoice 42 is in the archive.", {
  action: { label: "Undo", onClick: restore },
});
```

| Option     | Meaning                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `tone`     | `neutral` (default), `info`, `success`, `warning` or `danger`, with the look of an [`Alert`](alert.md)              |
| `title`    | A few words above the message                                                                                       |
| `action`   | One button. Pressing it also closes the message                                                                     |
| `duration` | Milliseconds: 5000, or 10000 for danger and with an action. With `Infinity` it stays until somebody closes it       |
| `id`       | A message with the same id takes the place of the one before, such as "Uploading…" and then "The file is uploaded." |

`toast()` gives back the id. `toast.dismiss(id)` takes one message away, and
`toast.dismiss()` all of them.

`ToastProvider` takes `placement`: `bottom-end`, `bottom`, `top-end`, `top`, or `auto`
without it. That is the bottom end, and the top on a window up to 600px wide, where the
actions of a page, its input and the keyboard of a phone are often below. The messages
stay inside of the safe area of the screen, if the page has `viewport-fit=cover`.
`limit` is 4 without it. A new message takes the place of the oldest, and the ones with
the tone `danger` stay the longest. `--ui-toast-width`, `--ui-toast-inset`,
`--ui-toast-background` and `--ui-toast-shadow` change the look.

## Behavior

- The time stops while the pointer or the focus is on the messages and while the tab is
  in the background.
- `warning` and `danger` interrupt a screen reader, the others wait. The messages are in
  a region with the name "Notifications".
- Escape closes the message that has the focus, and the focus goes back to where it was.
- With reduced motion they appear and go without moving.
- **With an open dialog.** While a modal `<dialog>` is open, the browser lets nobody
  press or read anything outside of it, whatever is drawn above. So the messages move
  into the dialog that is in front, and out of it when it closes. That works for
  `Dialog`, `Drawer` and any other element with `showModal()`.

## Tests

Every message has `data-toast` with its tone. This attribute is a part of the
[contract](contract.md):

```ts
await expect(page.locator('[data-toast="success"]')).toHaveText("Saved");
```

## Toast or something else

A message that somebody has to act on, or that is about a part of the page, belongs
there and stays: an [`Alert`](alert.md), the `error` of a [`FormField`](form.md) or an
[`ActionError`](handler-failures.md). Do not put anything into a toast that cannot be
found elsewhere, because it goes away.
