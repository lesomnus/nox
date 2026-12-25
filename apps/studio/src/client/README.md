# Edit server client

A typed client for `apps/studio/server`. It has no framework dependency except `react.tsx`, and it runs in browsers and Node. A page reaches the server through Vite under `/__nox/server`. Vite adds the run token, so the page never has it.

## Using it in a page

The page imports the screen from `@screen`. While someone edits, that module is their draft. `src/main.tsx` is the Studio page, and `harness.tsx` is a complete small example that `tests/server-sync.spec.ts` drives.

1. **Connect once**, before the first render:

   ```ts
   const { client, edit } = await connectStudio();
   ```

   Every tab has its own session in `sessionStorage`. A reload continues it and drops a drag that was open.

2. **Follow the screen module.** React Fast Refresh replaces the component in place, so the app keeps its state. `show` then gets the component with the layers and the source of the version that is on the screen.

   ```ts
   const first = await import("@screen").catch(() => undefined);
   const follower = followScreen(edit, first, show, leave);
   import.meta.hot?.accept("@screen", (next) => follower.replace(next));
   ```

   The last line has to be in the page's own module. It runs only if a refresh is not possible, which is when the file also exports something that is not a component. The state is lost then. It is lost too when the default export gets another name, or when its hooks change.

3. **Render through the boundary.** If a version throws, it keeps what the last good one looked like and reports the error to everyone. It also tells `edit` which version is visible, so that no edit is drawn twice.

   ```tsx
   <div ref={art}>
     <ScreenBoundary edit={edit} root={art} screen={screen} />
   </div>
   ```

   `useOverlay(edit, art, screen)` draws what the screen does not show yet. It returns a ref; call its `current` as the `leave` of step 2, because a drawn move changes elements that React is about to update. `applyOverlay` does the same outside React.

4. **Edit** with `edit.set`, `unset`, `insert`, `move`, `reparent`, `wrap`, `unwrap`, `retag`, `paste`, `duplicate`, `remove`, or `edit.apply` for several commands in one step.

   Pass the revision the IDs come from as `at`, because `edit` can be one step ahead of the screen. The promises reject with a `StudioError`. The state has the same error, so an event handler can end with `.catch(() => {})`.

5. **Drag** with a gesture. Everybody sees the draft in the running app, nothing is written before `commit`, and one gesture is one undo step.

   ```ts
   const gesture = edit.gesture({ at, summary: "Resize" });
   onPointerMove: gesture.update({ type: "set", id, name: "width", value });
   onPointerUp: gesture.commit().catch(() => {});
   onEscape: gesture.cancel();
   ```

   `update` takes the position relative to the **start** of the gesture, with the IDs from the start. Call it as often as the pointer moves; positions that arrive faster than the server answers are skipped. An open gesture holds the lease, so do not leave one open while nothing moves.

6. **Keep the selection.** Node IDs are positions in one revision. `edit.resolve(id, from, to)` gives the ID in another revision, or null if the node is gone. `edit.connects(from, to)` is false if somebody else made the change. Edits also return `nodes`.

## State

`edit.getState()` returns a new object for each change. `useEditState` follows it in React, `edit.subscribe` elsewhere.

- `source` is the text of the working document, also while it has syntax errors.
- `model` and `revision` describe the working document: the open draft of any session, or else the file. `savedRevision` is the file. While the file has syntax errors, `broken` is true and `model` stays the last good one.
- `overlay` lists edits of this client that the screen does not show yet. `useOverlay` draws properties and moves between siblings; pass it a `StyleOf` for properties it does not know. A layer list can draw them as well.
- `lease` tells who may edit, with `mine`. An edit takes the lease and gives it back. `edit.lock()` keeps it until `unlock()`. If somebody else has it, edits fail with `lease_held`.
- `pendingTask` is the open task on the document, for example of an AI session.
- `diagnostics` have a `stage`: `syntax`, `transform` (Vite) or `render` (a browser).
- `conflict` is set when the source changed under an edit, which was dropped. The state already has the new content. There is nothing to merge.
- `connected` is false while the server is away. The client reconnects and starts from a new snapshot.

## Everything else

`client.call(operation, params)` sends any operation of `PROTOCOL.md` with typed parameters and results, for example `lease.delegate`, `task.begin` for an AI session, or `history.read`. It repeats the request after a network failure. `client.state` is the live state of the whole server, with all sessions, documents, tasks and the history. `client.listen` reports every event. `await client.reached(answer.seq)` waits until `client.state` includes the effects of an answer.

Outside the browser, create `new StudioClient({ url, token, label })` with the values of the server's ready line.
