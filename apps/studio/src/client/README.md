# Edit server client

A typed client for `apps/studio/server`. It has no framework dependency except `react.tsx`, and it runs in browsers and Node. A page reaches the server through Vite under `/__nox/server`. Vite adds the run token, so the page never has it.

## Using it in a page

The page imports the screen from `@screen`. While someone edits, that module is their draft. `src/main.tsx` is the Studio page, and `harness.tsx` is a complete small example that `tests/server-sync.spec.ts` drives.

1. **Connect once**, before the first render:

   ```ts
   const { client, edit } = await connectStudio();
   ```

   Every tab has its own session in `sessionStorage`. A reload continues it and drops a drag that was open. When the tab closes, others can edit the file within 2 seconds.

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

   To show another file in the same page, open an `EditSession` for it, stop the follower with `pause()`, and give `open(module, reason)` the module of that file once it is imported. `src/frame/main.tsx` does this. `edit.describe` gives the entries of the history better words than the names of the commands.

   `useOverlay(edit, art, screen)` draws what the screen does not show yet. It returns a ref; call its `current` as the `leave` of step 2, because a drawn move changes elements that React is about to update. `applyOverlay` does the same outside React.

4. **Edit** with `edit.set`, `unset`, `insert`, `move`, `reparent`, `wrap`, `unwrap`, `retag`, `paste`, `duplicate`, `remove`, or `edit.apply` for several commands in one step and for `extract`.

   Pass the revision the IDs come from as `at`, because `edit` can be one step ahead of the screen. The promises reject with a `StudioError`. The state has the same error, so an event handler can end with `.catch(() => {})`.

5. **Drag** with a gesture. Everybody sees the draft in the running app, nothing is written before `commit`, and one gesture is one undo step.

   ```ts
   const gesture = edit.gesture({ at, summary: "Resize" });
   onPointerMove: gesture.update({ type: "set", id, name: "width", value });
   onPointerUp: gesture.commit().catch(() => {});
   onEscape: gesture.cancel();
   ```

   `update` takes the position relative to the **start** of the gesture, with the IDs from the start. Call it as often as the pointer moves; positions that arrive faster than the server answers are skipped. With `drawn: true`, for a caller that draws the overlay itself, the server gets a position only when the pointer rests or lets go. Then `update(command, { quiet: true })` does not tell the listeners of each position either, and `drawnNow()` returns what to draw. Call `touch` when the pointer moves without a new position. An open gesture holds the lease, so do not leave one open while nothing moves.

6. **Keep the selection.** Node IDs are positions in one revision. `edit.resolve(id, from, to)` gives the ID in another revision, or null if the node is gone. `edit.connects(from, to)` is false if somebody else made the change. Edits also return `nodes`.

## State

`edit.getState()` returns a new object for each change. `useEditState` follows it in React, `edit.subscribe` elsewhere.

- `source` is the text of the working document, also while it has syntax errors.
- `model` and `revision` describe the working document: the open draft of any session, or else the file. `savedRevision` is the file. While the file has syntax errors, `broken` is true and `model` stays the last good one. While the finished draft of an agent waits for this person, edits, undo and redo are about that draft instead of the file (`task.amend`).
- `overlay` lists edits of this client that the screen does not show yet. `useOverlay` draws properties and moves between siblings; pass it a `StyleOf` for properties it does not know. A layer list can draw them as well.
- `lease` tells who may edit, with `mine`. An edit takes the lease and gives it back. `edit.lock()` keeps it until `unlock()`. If somebody else has it, an edit tries again for a second and then fails with `lease_held`.
- `pendingTask` is the open task on the document, for example of an AI session.
- `diagnostics` have a `stage`: `syntax`, `transform` (Vite) or `render` (a browser).
- An edit names the `revision` it started from. If somebody changed the source since, the client finds the same layer in the new version and makes the edit there, as long as the layer itself is unchanged.
- `conflict` is set when the layer changed under an edit, which was dropped. The state already has the new content.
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

Publish it whenever it changes, with the revision its node ID comes from. AI sessions read it as “this”. `others` are the nodes selected with it. The result names the component, which the default scope needs. Ignore a `revision_conflict`: another selection follows.

```ts
const selection = await publishSelection(client, {
  document: edit.document,
  revision: evaluated()?.model.revision,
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
- `openGrants(task)` lists what the person has to agree to by name, such as a host that the code talks to. Give each one a tick, and pass the `grant` of the ticked ones to `approveExecution` and `commitTask`. Both fail with `acknowledgement_required` while one is missing. `task.capabilities` has everything that the code newly does.
- `commitTask` also allows the code to run, since saved code runs. With `task.execution === "denied"` it fails; offer `approveExecution` or `discardTask`.
- With `state.policy.execution === "never"`, hide “Run it” and say that the code runs only after saving.
- **Changes:** `task.changes` has one entry per file. `describeChanges(change)` returns lines such as “Added ProfileCard.toggleFollow”. For a diff, `readTask(client, task.id)` returns `files` with `baseSource` and `source`.
- **Say what allowing means.** The code runs in the frames with the screen. It cannot reach the edit server, but it can use the network and read the files of the project. `task.capabilities` is advice from reading the code, not a sandbox.

### Agents that run elsewhere

`aiSessions(state)` lists AI sessions with their open `task`. To hand something to one without a task: `delegateTask(client, { summary, actor: session.id, scope })`. While its draft waits for this person, `askForMore(client, task, request)` hands it the next request for the same draft. Everything after that is the task card. A task with the `reason` `answered` changed nothing, and its `note` is the answer.

### History panel

`state.history.entries` is oldest first. Each has `summary`, `by` (`kind` and `label`), `at`, `undone`, and `documents` with `path` and `changes`, which can be null. `describeChanges` works here too. `history.undo` and `history.redo` name the next entry in each direction. `readHistory(client, entry.id)` returns `files` with `before` and `after` for a diff. `edit.undo()` and `edit.redo()` go through the entries of this session that changed this document, and an AI task over several files is one step. Without such an entry, the result has no `entry`, and `edit.stepElsewhere("undo")` is the next one in other files. Ask before you pass it to `edit.undo(entry)`, because nobody sees that file change.

`edit.undo()` and `edit.redo()` move through the entries whose `owner` is this session. If somebody else changed the same nodes since, `edit.getState().error` explains it, and `error.anyway` is there if the step still fits. `edit.undo(error.anyway.entry, { force: true })` then does it. `error.changed` is there if a file that came with the entry was changed since. `edit.undo(entry, { changed: "bring_back" })` puts its content back into the file it is from, if it `fits`, and `"keep"` leaves it there.

`harness.tsx` stays the smallest page. `tests/agent-chat.spec.ts` drives all of this with `NOX_STUDIO_AGENT=scripted`.
