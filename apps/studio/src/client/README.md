# Edit server client

A typed client for `apps/studio/server`. It has no framework dependency except `react.tsx`, and it runs in browsers and Node. A page reaches the server through Vite under `/__nox/server`. Vite adds the run token, so the page never has it.

## Adopting it in the Studio UI

The page still gets the screen from `@screen`, with the model of the rendered version as `__nox`. While someone edits, that module is their draft.

1. **Connect once**, before the first render:

   ```ts
   import { connectStudio, keepFresh } from "./client";
   const { client, edit } = await connectStudio();
   ```

   Every tab has its own session in `sessionStorage`. A reload continues it and drops a drag that was open.

2. **Render through the boundary.** It keeps the last good screen if a new one throws, reports the error to everyone, and tells `edit` which version is visible. The last part is what prevents a drop from being drawn twice, so call `edit.renderSucceeded(revision)` yourself if you do not use it.

   ```tsx
   import { ScreenBoundary, useEditState, useOverlay } from "./client/react";
   const state = useEditState(edit);
   useOverlay(edit, artRef, screen);
   <div ref={artRef}>
     <ScreenBoundary edit={edit} screen={screen} onShow={setShown} />
   </div>;
   ```

3. **Handle hot updates.** Vite passes no module if the new one threw while it was evaluated:

   ```ts
   import.meta.hot.accept("@screen", (next) => {
     if (next) render(next as unknown as ScreenModule);
     else edit.renderFailed(edit.getState().revision, "The module threw.");
   });
   keepFresh(() => current.__nox.revision);
   ```

4. **Replace `send(command)`**, `/__nox/edit`, the `sending` flag and the `History` state:

   | Before                              | After                                                      |
   | ----------------------------------- | ---------------------------------------------------------- |
   | `send({ type: "set", … })`          | `edit.set(id, name, value, { at: screen.__nox.revision })` |
   | `send({ type: "insert", … })`       | `edit.insert(id, name, { at })`                            |
   | `send({ type: "move", … })`         | `edit.move(id, to, { at })`                                |
   | `send({ type: "undo" })`, `"redo"`  | `edit.undo()`, `edit.redo()`                               |
   | `history.undo && history.revision…` | `state.canUndo`, `state.canRedo`                           |
   | `sending`                           | `state.busy`, which does not have to disable anything      |
   | The error of a response             | `state.error` and `state.conflict`, cleared by `dismiss()` |

   `at` is the revision the IDs come from. Pass it whenever they come from the rendered module, because the model can be one step ahead of the screen.

   These methods return promises that reject with a `StudioError`. The state has the same error, so an event handler can end with `.catch(() => {})`.

5. **Replace the inline preview** of number fields and the resize handle, and `stageMove` for the canvas, with a gesture. Nothing is written before `commit`, and one gesture is one undo step.

   ```ts
   const gesture = edit.gesture({ at, summary: "Resize" });
   onPointerMove: gesture.update({ type: "set", id, name: "width", value });
   onPointerUp: gesture.commit().catch(() => {});
   onEscape: gesture.cancel();
   ```

   `update` takes the position relative to the **start** of the gesture, with the IDs from the start. Call it as often as the pointer moves; positions that arrive faster than the server answers are skipped. Hold the gesture in a ref.

6. **Keep the selection.** Node IDs are positions in one revision. After an edit of this client, `edit.resolve(id, fromRevision, toRevision)` gives the new ID, or null if the node is gone or somebody else made the change. Edits also return `nodes`.

7. When nothing uses `/__nox/edit` any more, delete `apps/studio/vite/legacy-edit.ts` and its lines in `vite/index.ts`.

`harness.tsx` is a complete small example, and `tests/server-sync.spec.ts` drives it.

## State

`edit.getState()` returns a new object for each change. `useEditState` follows it in React, `edit.subscribe` elsewhere.

- `model` and `revision` describe the working document: the open draft of any session, or else the file. `savedRevision` is the file. While the file has syntax errors, `broken` is true and `model` stays the last good one.
- `overlay` lists edits of this client that the screen does not show yet. `useOverlay` draws numbers and moves between siblings. A layer list can draw them as well.
- `lease` tells who may edit, with `mine`. An edit takes the lease and gives it back. `edit.lock()` keeps it until `unlock()`. If somebody else has it, edits fail with `lease_held`.
- `pendingTask` is the open task on the document, for example of an AI session.
- `diagnostics` have a `stage`: `syntax`, `transform` (Vite) or `render` (a browser).
- `conflict` is set when the source changed under an edit, which was dropped. The state already has the new content. There is nothing to merge.
- `connected` is false while the server is away. The client reconnects and starts from a new snapshot.

## Everything else

`client.call(operation, params)` sends any operation of `PROTOCOL.md` with typed parameters and results, for example `lease.delegate`, `task.begin` for an AI session, or `history.read`. It repeats the request after a network failure. `client.state` is the live state of the whole server, with all sessions, documents, tasks and the history. `client.listen` reports every event. `await client.reached(answer.seq)` waits until `client.state` includes the effects of an answer.

Outside the browser, create `new StudioClient({ url, token, label })` with the values of the server's ready line.

## Building the chat and the Tasks and History panels

Everything below is exported from `./client`, the hooks from `./client/react`. A task is always read from the live state, so agents in the chat and agents somebody runs elsewhere look the same.

```tsx
const state = useServerState(client); // tasks, sessions, history, selections, policy
const { turns, running, connected } = useChat(chat);
```

### Selection

Publish it whenever it changes, with the revision its node ID comes from. AI sessions read it as “this”. The result names the component, which the default scope needs. Ignore a `revision_conflict`: another selection follows.

```ts
const selection = await publishSelection(client, {
  document: edit.document,
  revision: screen.__nox.revision,
  node: "n1",
});
await publishSelection(client, null); // nothing selected
```

### Chat panel

1. `agentStatus()` once. If `available` is false, show `reason` in place of the input. Offer `external.command` and `external.config` with a copy button either way.
2. Show the scope as chips above the input, from `defaultScope(selection)`, or `defaultScope({ document: edit.document, component: null })` without a selection. Let the person change it before sending: component or whole file, `code`, `imports`.
3. The first message is `const chat = await startChat(client, { prompt, scope })`. Later ones are `sendMessage(chat, prompt, scope)`, only while `running` is false. Errors to expect: `lease_held` (somebody else edits the file), `review_first` (an earlier result waits; `details.task` names it), `agent_unavailable`.
4. Render `turns`. Each has the `prompt`, the `selection` as a chip, and `parts` in order: `text` (Markdown), `tool` (one line with `title`; `state` is `running`, `done` or `failed` with `detail`) and `error`. While `running`, show a stop button that calls `cancelChat(chat)`.
5. Below the last turn, show the card of `openTask(client, chat.getState())`, described next. `outcome` tells how a finished turn ended: `review`, `saved`, `answered` (no change), `cancelled`, `failed` or `interrupted` (Vite restarted).
6. `listChats()` lists earlier chats, and `new Chat(client, id)` opens one. Call `chat.close()` when the panel closes.

### Task card

List `aiTasks(state)`. `task.by.label` is the agent and `task.summary` the request. `taskPhase(task)` decides what to show:

| Phase             | Show                                                                                    | Buttons                                             |
| ----------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `working`         | A spinner and the changes so far                                                        | Discard: `discardTask`                              |
| `asks_scope`      | `task.expansion.reason`, and its `targets`, `operations`, `code` and `imports`          | Allow: `approveScope`. Refuse: `denyScope`          |
| `asks_execution`  | “New code is not running yet”. The canvas shows the version before it.                  | Run it: `approveExecution`. Refuse: `denyExecution` |
| `review`          | `task.note`, the changes, and the row above as well while `task.execution` is `pending` | Save: `commitTask`. Discard: `discardTask`          |
| `saved` and so on | One line with the result and `task.reason`                                              | None                                                |

- All helpers take `(client, task)`. Pass the task that is on the screen: an answer is for its `step`, and fails if the agent has moved on.
- Only the session in `task.approver` can answer. Compare it with `client.session` and show the card without buttons to others.
- `commitTask` also allows the code to run, since saved code runs. With `task.execution === "denied"` it fails; offer `approveExecution` or `discardTask`.
- With `state.policy.execution === "never"`, hide “Run it” and say that the code runs only after saving.
- **Changes:** `task.changes` has one entry per file. `describeChanges(change)` returns lines such as “Added ProfileCard.toggleFollow”. For a diff, `readTask(client, task.id)` returns `files` with `baseSource` and `source`.
- **Say what allowing means.** The code runs in this page with everything the page can do. The checks tell what changed, not what it does.

### Agents that run elsewhere

`aiSessions(state)` lists AI sessions with their open `task`. To hand something to one without a task: `delegateTask(client, { summary, actor: session.id, scope })`. Everything after that is the task card.

### History panel

`state.history.entries` is oldest first. Each has `summary`, `by` (`kind` and `label`), `at`, `undone`, and `documents` with `path` and `changes`, which can be null. `describeChanges` works here too. `history.undo` and `history.redo` name the next entry in each direction. `readHistory(client, entry.id)` returns `files` with `before` and `after` for a diff. `edit.undo()` and `edit.redo()` go through the entries of the open screen, and an AI task over several files is one step.

`harness.tsx` stays the smallest page. `tests/agent-chat.spec.ts` drives all of this with `NOX_STUDIO_AGENT=scripted`.
