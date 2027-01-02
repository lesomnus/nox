# Nox Studio edit server protocol

Version `nox-studio.v1`. The server is the only writer of the product's TSX files and CSS Modules among the clients that take part in Studio: the Studio UI, AI agents and IDE integrations. React and HMR stay with Vite.

## Running

`npm run dev:studio` starts the server together with Studio. `npm run dev:studio:server` at the repository root runs it alone on `http://127.0.0.1:6011`. The first line on standard output is JSON:

```json
{
  "event": "ready",
  "url": "http://127.0.0.1:6011",
  "token": "…",
  "agentToken": "…"
}
```

`--port 0` picks a free port. `--allow-origin` and `--allow-host` extend the allowlists. `--own <dir>`, which can be repeated, names a directory with sources of Studio itself; `document.open` refuses its files. `--state-dir` moves the directory for the write journal, for prepared files, for the undo history and for the drafts that wait for a person. `--execution-policy` is `ask` (default), `trusted-session` or `never`; see [Running code](#running-code). `--catalog <file>` replaces the catalog of components. It can also say in `format` how the project formats its files: `default` and, by path, `files` have the settings of Prettier under their own names, such as `printWidth` and `singleQuote`. `--exit-with-stdin` stops the server when its parent goes away. `NOX_STUDIO_TOKEN` and `NOX_STUDIO_AGENT_TOKEN` fix the run tokens; without them every run creates new ones.

## Transport

| Route            | Use                                          |
| ---------------- | -------------------------------------------- |
| `POST /v1/rpc`   | Every request, as JSON                       |
| `GET /v1/events` | WebSocket with a snapshot followed by events |
| `GET /v1/health` | Name and protocol version; needs no token    |

Requests use HTTP because each one needs exactly one answer, a retry and a status code. Events use a WebSocket rather than server-sent events for two reasons. `EventSource` cannot send credentials except in the URL, where they end up in logs. The server also has to notice a vanished client, which it does with ping frames every 15 seconds. The stream is one-way: the server ignores what clients send on it.

### Access

- The server binds to a loopback address and refuses any other.
- `Host` must be in the allowlist (`127.0.0.1:<port>` and `localhost:<port>` by default). This stops DNS rebinding.
- If `Origin` is present it must be in the allowlist (`http://127.0.0.1:6010` and `http://localhost:6010` by default). Allowed origins get CORS headers.
- Every route except health needs a run token: `Authorization: Bearer <token>`. The **agent token** can open and use AI sessions only. Give it to AI processes, and keep the other token from them; otherwise an agent could approve its own requests as a human. While it runs, the server keeps its address and the agent token in `agent.json` in the state directory, readable by its owner only, where the MCP adapter finds them. `catalog` in that file is the path of the catalog that `--catalog` named. The user's token is never written.
- Requests other than `session.open` need the session key: `X-Nox-Session: <key>`.
- A browser cannot set headers on a WebSocket. It offers subprotocols instead, and the server selects the first: `new WebSocket(url, ["nox-studio.v1", "token.<token>", "session.<key>"])`.

### Paths

Paths are relative to the workspace root. The server resolves aliases and symbolic links and refuses a result outside the root. It opens existing `.tsx` and `.css` files only, and none in `.git`, `node_modules` or `.nox-studio`.

A document is the canonical file, so every alias opens the same document. Hard links have no canonical name; the server refuses a file with more than one (`hard_linked`). It checks both again before each write, because a directory can turn into a symbolic link after a document was opened.

## Identifiers

| Name             | Form and lifetime                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `epoch`          | Random, one per server run. Sessions, leases, tasks and sequence numbers of another epoch mean nothing.    |
| Session ID       | `s-1`. Public; appears in events. The session **key** is secret and proves ownership.                      |
| Document ID      | `d-` and 16 hex digits derived from the canonical path. The same after a restart and for every alias.      |
| Revision         | Lowercase hex SHA-256 of the UTF-8 content. Equal to `revision()` in `src/source/tsx.ts`.                  |
| `requestId`      | Chosen by the client, 1 to 128 bytes, unique per attempt. Use a UUID.                                      |
| Task ID          | `t-1`. A task is also the transaction: it is begun, changed, previewed, and committed or rolled back once. |
| History entry ID | `h-1`. One committed task or save.                                                                         |
| `seq`            | Event sequence number. Starts at 1 in each epoch and increases by exactly 1.                               |

## Requests

```json
{
  "requestId": "5f0c…",
  "op": "document.read",
  "params": { "document": "d-0123456789abcdef" }
}
```

`params` is always an object. Unknown fields are refused. The answer has one of two forms, and the HTTP status follows the error code.

```json
{ "ok": true, "requestId": "5f0c…", "epoch": "…", "seq": 12, "result": {} }
{ "ok": false, "requestId": "5f0c…", "epoch": "…", "seq": 12, "error": { "code": "revision_conflict", "message": "…", "details": {} } }
```

`seq` is the last event issued when the request finished. A client that has applied events up to `seq` has seen the effects of the request. `requestId` is null if the server could not read it.

### Retrying

The server stores the answer to every request that is not a read, successful or not. Sending the same ID and the same content again returns the stored answer without applying the request again. This also holds while the first copy is still running, after the client disconnected, and after the session ended. The same ID with different content fails with `request_id_reused`.

- After a network failure, resend the same request with the same ID.
- To try again after an error answer, send a new ID.
- The last 256 answers per session are kept. A later copy of an older request is treated as new. It still cannot do harm, since each write names the revision it was made for.
- After a restart the server knows no session. `session.open` with the last key as `resume` gives the session its ID and that key back if the undo history has entries of it. Asking again has the same answer, in case the first one got lost. Without such entries it is a new session with a new key.
- IDs of `session.open` are shared by all holders of the same run token. A UUID keeps two clients from receiving one session.

Reads (`state.read`, `document.read`, `document.preview`, `document.outline`, `document.ranges`, `task.read`, `history.read`) are always answered afresh.

### Operations

| Operation                | Parameters                                                                                                                 | Result                                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session.open`           | `kind`: `human`, `ai` or `tool`, `label`, `idleMs`?, `resume`?                                                             | `session`, `key`, `sessionTtlMs`                                                                                                                        |
| `session.close`          | —                                                                                                                          | —                                                                                                                                                       |
| `state.read`             | —                                                                                                                          | The state of a snapshot, and `session`: the ID of the session that asks                                                                                 |
| `catalog.reload`         | —                                                                                                                          | Nothing. The server reads the file of `--catalog` again. Tool sessions only.                                                                            |
| `workspace.list`         | —                                                                                                                          | [`files`](#files-to-open) and `truncated`                                                                                                               |
| `document.open`          | `path`                                                                                                                     | `document`: `id`, `path`, `revision`, `source`, `deleted` and the engine's `model`                                                                      |
| `document.create`        | `path`, `source`                                                                                                           | The same, for a [new file](#new-files)                                                                                                                  |
| `document.overwrite`     | `document`                                                                                                                 | Lets this session [replace a read-only file](#read-only-files)                                                                                          |
| `document.read`          | `document`                                                                                                                 | The same, after checking the disk                                                                                                                       |
| `document.preview`       | `document`, `revision`?                                                                                                    | The [working content](#working-content) as the development server should run it                                                                         |
| `document.extract`       | `document`, `revision`, `id`, `to`?, `name`, `module`?, `scope`?                                                           | `document` and the `source` of the file for a [new component](#new-components). Nothing is written.                                                     |
| `document.outline`       | `document`, `task`?                                                                                                        | `outline`: the declarations and their parts, in the draft of the task or the working content                                                            |
| `document.ranges`        | `document`, `task`                                                                                                         | `revision` and the `ranges` the task may replace: `id`, `kind`, `symbol`, `node`, `range` and `text`                                                    |
| `document.save`          | `document`, `token`, `baseRevision`, `source`                                                                              | `document`, `revision`, `changed`, `entry`. Replaces the whole text. Human sessions only.                                                               |
| `lease.acquire`          | `documents`, `ttlMs`?                                                                                                      | `leases`, for all documents or none                                                                                                                     |
| `lease.renew`            | `leases`: `[{document, token}]`, `ttlMs`?                                                                                  | `leases`                                                                                                                                                |
| `lease.release`          | `leases`                                                                                                                   | —                                                                                                                                                       |
| `lease.delegate`         | `leases`, `to` (AI session ID), `ttlMs`?, `settle`?                                                                        | `leases` with the new owner                                                                                                                             |
| `lease.reclaim`          | `documents`                                                                                                                | `leases` that returned                                                                                                                                  |
| `task.begin`             | `summary`, `request`?, `context`?, `actor`?, `targets`, `operations`?, `code`?, `imports`?, `review`?, `leases`, `settle`? | `task`                                                                                                                                                  |
| `task.read`              | `task`                                                                                                                     | What `task.preview` returns, without changing the state                                                                                                 |
| `task.apply`             | `task`, `edit`                                                                                                             | `task`, `applied`, and the `files` that were edited, with the draft's `revision`, `source`, `model`, `nodes` and `summary`                              |
| `task.batch`             | `task`, `edits` (1 to 200), `fromBase`?, `dryRun`?, `check`?                                                               | The same                                                                                                                                                |
| `task.undo`              | `task`, `steps`                                                                                                            | What `task.batch` returns, without `nodes`. Takes back the last batches of the actor                                                                    |
| `task.preview`           | `task`                                                                                                                     | `task`, all `files` with `path`, `baseRevision`, `baseSource`, `revision`, `source`, `model` and `summary`, `commands`, and the `steps` for `task.undo` |
| `task.submit`            | `task`, `step`, `note`?                                                                                                    | `task`, which now waits for its approver                                                                                                                |
| `task.execution.resolve` | `task`, `step`, `approve`, `acknowledge`?                                                                                  | `task`. The approver lets the code of this step run, or refuses.                                                                                        |
| `task.run`               | `summary`, `edits` (1 to 200), `extend`?, `create`?                                                                        | `task`, `files` as from `task.batch`, `entry` and `documents` as from `task.commit`. Human sessions only.                                               |
| `task.amend`             | `task`, `summary`, `edits` of one document, `gesture`?                                                                     | What `task.batch` returns. By the approver of a submitted task                                                                                          |
| `task.amend.undo`        | `task`, `gesture`?                                                                                                         | `task`                                                                                                                                                  |
| `task.amend.redo`        | `task`                                                                                                                     | `task`                                                                                                                                                  |
| `task.commit`            | `task`, `step`, `shown`?, `acknowledge`?                                                                                   | `task`, `entry` (history entry ID, or null if nothing changed), `documents` with their revisions                                                        |
| `task.rollback`          | `task`, `force`?, `note`?                                                                                                  | `task`                                                                                                                                                  |
| `task.restore`           | `task`                                                                                                                     | `task`, `applied`, `left`: how many changes of the lost draft fit and how many do not                                                                   |
| `task.adopt`             | `task`                                                                                                                     | `task`. By a person, for the work of an AI session whose approver is gone: `unattended`                                                                 |
| `task.continue`          | `task`, `actor`, `request`?, `context`?                                                                                    | `task`. By the approver, for a submitted draft. See "Asking for more" in [Tasks](#tasks)                                                                |
| `task.expand`            | `task`, `targets`?, `operations`?, `code`?, `imports`?, `reason`                                                           | `task` with the open `expansion`, and its ID as `expansion`                                                                                             |
| `task.resolve`           | `task`, `expansion`, `approve`, `leases`?                                                                                  | `task`                                                                                                                                                  |
| `task.attach`            | `task`, `leases`                                                                                                           | `task`                                                                                                                                                  |
| `capture.request`        | `task`, `document`, `width`?, `node`?, `show`?, `layout`?                                                                  | `capture` (ID). Asks the approver of the task for a [picture](#pictures).                                                                               |
| `capture.resolve`        | `capture`, and `picture`, `layout` or `problem`                                                                            | —                                                                                                                                                       |
| `capture.read`           | `capture`                                                                                                                  | `state`: `waiting`, `done` with `picture`, or `failed` with `problem`                                                                                   |
| `check.request`          | `task`                                                                                                                     | `check` (ID, or null). Has the [types](#types) of the drafts checked.                                                                                   |
| `check.files`            | `check`                                                                                                                    | `files`, each with `document`, `path`, `source` and `base`. Tool sessions only.                                                                         |
| `check.resolve`          | `check`, and `errors` or `problem`                                                                                         | —. Tool sessions only.                                                                                                                                  |
| `check.read`             | `check`                                                                                                                    | `state`: `waiting`, `done` with `errors` and their `count`, or `failed` with `problem`                                                                  |
| `preview.report`         | `document`, `revision`, `stage`: `transform` or `render`, `diagnostics`                                                    | —                                                                                                                                                       |
| `selection.publish`      | `selection`: null or `document`, `revision`, `node`?, `others`?                                                            | `selection` with `path`, `name`, `component`, `line`, `tag` and `range`, and `others` with the same of each other node. Human sessions only.            |
| `conditions.publish`     | `document`, `revision`, `nodes`: by node and property a list of texts, such as `32px from 768px up, by md:p-8`             | — . Human sessions only                                                                                                                                 |
| `conditions.read`        | `document`                                                                                                                 | `conditions`: null or the `revision` and `nodes` that a page published last                                                                             |
| `history.follow`         | `document`, `documents`                                                                                                    | — . Human sessions only                                                                                                                                 |
| `history.undo`           | `leases`, `document`?, `entry`?, `force`?, `changed`?                                                                      | `entry`, `documents` with their revisions, and `kept`                                                                                                   |
| `history.redo`           | The same                                                                                                                   | The same                                                                                                                                                |
| `history.read`           | `entry`                                                                                                                    | `entry` with `commands` and `files`: `document`, `path`, `before` and `after` with their `revisions`, `changes`                                         |

A session stays alive while it has an event stream, and otherwise for 5 minutes after its last request. With `idleMs` (at least 1000), it also ends after that long without a request and without an open task, whether or not it has a stream. The chat uses this, so that a finished conversation is not listed among those who are here.

**Names and colors.** The `label` in the answer is what everybody calls the session. If an open session has the requested label already, a human session gets the next number (`Window 1`, `Window 2`) and an AI session a number in parentheses (`Claude (2)`), because the name of a model can end with a number of its own. `color` is a number from 0 to 7, which no other session has while there are at most eight. A client picks the actual color. An AI session should be called by its agent and what it works on.

**Tools.** A `tool` session belongs to a program that serves the others, such as the development server. It can read and send `preview.report`, and it can neither acquire a lease nor undo. Clients do not list it among those who are here.

## Events

The first message on a stream is a snapshot. Every later message is an event.

```json
{ "type": "snapshot", "epoch": "…", "seq": 41, "state": { "sessions": [], "documents": [], "leases": [], "tasks": [], "history": {}, "diagnostics": [], "selections": [], "policy": { "execution": "ask" }, "recovery": null } }
{ "type": "event", "epoch": "…", "seq": 42, "event": "document.changed", "data": {} }
```

- Every client gets the same events in the same order. An event is issued after its change took effect.
- The snapshot and the subscription are taken together, so the first event has the snapshot's `seq` plus 1.
- **Reconnecting** starts from a new snapshot. The server does not replay missed events. Replace the local state with the snapshot instead of merging it.
- `state.tasks` includes the `drafts` of open tasks and the last 100 ended tasks.
- A client that reads too slowly gets a new snapshot in the middle of the stream. Handle a snapshot at any time.

| Event                | Data                                                                                                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session.opened`     | `session`: `id`, `kind`, `label`, `color`, `connected`                                                                                                                                                                                 |
| `session.changed`    | `session`. A stream connected or disconnected.                                                                                                                                                                                         |
| `session.closed`     | `session` (ID), `reason`: `closed` or `expired`                                                                                                                                                                                        |
| `document.opened`    | `document`: `id`, `path`, `revision`, `source`                                                                                                                                                                                         |
| `document.changed`   | `document`, `previousRevision`, `origin`. `origin.kind` is `save` (with `session`), `commit` (with `session` and `task`), `undo` or `redo` (with `session` and `entry`), or `external`.                                                |
| `lease.changed`      | `document` (ID), `lease` or null, `reason`: `acquired`, `delegated`, `released`, `reclaimed`, `expired`, `disconnected`, `session_closed`, `external_change` or `deleted`                                                              |
| `document.deleted`   | `document` (ID)                                                                                                                                                                                                                        |
| `task.changed`       | `task`. It began, changed state or scope, or has an open or answered expansion.                                                                                                                                                        |
| `task.draft`         | `task` (ID), `step`, `state`, `execution`, `changes`, `capabilities`, `acknowledged`, `types`, `byHand`, `drafts`: the changed files with `document`, `baseRevision`, `revision`, `source` and `preview`. Also sent when code may run. |
| `selection.changed`  | `session`, `selection` or null. A closed session loses its selection without an event.                                                                                                                                                 |
| `preview.reported`   | `document`, `revision`, `session`, `stage`, `diagnostics`. Empty `diagnostics` withdraw an earlier report.                                                                                                                             |
| `capture.requested`  | `capture` (ID), `session` (who is asked), `task`, `document`, `width`, `node`, `show`, `layout`                                                                                                                                        |
| `check.requested`    | `check` (ID), `task` (ID, or null). Tool sessions answer.                                                                                                                                                                              |
| `history.changed`    | `history`: `entries`, `undo`, `redo`                                                                                                                                                                                                   |
| `catalog.changed`    | Nothing. Components have other properties now, so ask for `document.preview` again. The revision of a document can be the same.                                                                                                        |
| `components.changed` | `document` (ID). The components that this file exports take something else now, so ask for `document.preview` of the files that use them again.                                                                                        |
| `recovery.finished`  | `files`: `path`, `result`. An interrupted write was put right.                                                                                                                                                                         |

## Files to open

`workspace.list` finds the TSX files below the root, sorted by path. Each has a `path`, `screen: true` if it has a default export, and, if it cannot be shown as a screen, a `problem` that says why: it exports no component, it holds Storybook stories, it is too large, unreadable, or has several hard links. The check only looks at the text, so a file without a problem can still fail to run.

The list leaves out hidden files, what a `.gitignore` or `.ignore` below the root names, `node_modules`, the output directories `dist`, `out`, `target`, `coverage` and `storybook-static`, symbolic links, and the `--own` directories. It ends after 5000 files with `truncated: true`. `document.open` does not depend on the list. It opens any other TSX file inside the root by its path, and refuses `.git`, `node_modules`, the state directory and the `--own` directories.

## Read-only files

A save replaces the file, which its folder allows although the file itself is read-only. So the server looks at the file first and refuses with `read_only`. `details` has the `document`, its `path` and `overwrite`, which is true if `document.overwrite` helps. That is only for sessions of a person: from then on this session replaces that file, also with undo and redo, and the file stays read-only. It never covers what an AI session wrote. Such a session gets the refusal with its first edit of the file, and a draft from before cannot be committed.

## New files

`document.create` writes `source` to `path` and opens the file. Only a session of a person may do that. The path is relative to the root and its folder has to exist. The name starts with a letter or a digit, has only ASCII letters, digits, `.`, `-` and `_`, and ends with `.tsx`. The folders that `document.open` refuses are refused here too, and so is a link that leads outside. A file that exists is never replaced (`already_exists`). The history has no entry for a new file, because there is no version before it.

### New components

`extract` moves an element, or siblings from `id` to `to`, into a component called `name`, and leaves an instance of it with what the elements use from around them. Without `module` the component is added to the same file. `module` is the path of a file from this one without `.tsx`, such as `./card` or `../components/card`. With it, the command adds an import of `name` from there and nothing else, so the file has to exist: a client asks for its `source` with `document.extract`, which takes the same `module` for the imports of the new file, and sends it as `create` with the `task.run` of the command, for the same `revision`.

`create` is `{ path, source }`, for sessions of a person. The file is there only as long as the change: if the change fails it is removed again, undo removes it after the other files are back, and redo writes it before them. A file that is there with the same content is used and never removed, and one with other content fails with `already_exists`. Undo leaves the file if it was changed since, if somebody has its lease or a draft of it, or if other code of the project seems to import it. The answer then has its path as `kept`.

`document.extract` fails with `revision_conflict` if the document has moved on, and with `edit_rejected` for the reasons that the command has: `invalid_name` (it does not start with a capital letter), `name_taken`, `not_siblings` and `needs_scope`, whose message names what cannot be passed on.

`expose` makes a value of the element `id` a property of the component around it, called `as`. `name` is the field with the value, `content` for the text. The property is optional and has the old value as its default, so that every use stays as it is, and the command adds its type to that of the props. If the element does not have the property, the new one has the default of the catalog, or none if there is none. With `children` as `name` and `as`, what is inside of the element becomes the default of `children`. The component has to be a function that takes no parameter, or one that takes its properties apart, with a type literal or with a type or an interface of the file that nothing else uses. The reasons to refuse it are `invalid_name` (it does not start with a small letter or is a word of the language), `name_taken`, `invalid_path` (the element has no text of its own), `not_container`, `locked_property` and `needs_scope`, whose message says what is in the way. A task needs the operation `expose`, and a target that has the whole component and the type of its props. It needs no `logic` for it.

The `components` of a model are those that the file declares: `name`, `line`, `start` and `end` of the code, `top` if nothing is around it, and the `exports` that other files import it by. An instance of one is a layer with `local` and the same `definition.start`.

## Leases

One session at a time may change a file. All components of a file share its lease. Other sessions keep reading, receiving events and previewing.

A lease has `document`, `token`, `owner`, `delegatedFrom` and `expiresInMs`. The **token** is a number from one increasing counter. Every change of hands issues a new one, and every write is checked against the owner and the current token. A delayed request therefore fails even if the same session has regained the lease in the meantime: `lease_required` if nobody holds it, `lease_held` if another session does, and `lease_stale` if the token is old. A `document.save` whose token is old because the file changed fails with `revision_conflict`, as the save would with the new token. Tokens are not secret, since using one also takes the owner's session key.

- **Acquire** takes all named documents or none. Acquiring a lease that the session already holds renews it and returns the current token.
- **Renew** in time. The default duration is 60 seconds; `ttlMs` may be 1000 to 300000. Renewing every third of the duration works well. A renewal causes no event.
- **Disconnecting.** When the last event stream of a session ends, because its tab was closed or crashed, it has 1.2 seconds to come back. A reload takes less, and continues with the same leases and tokens. After that the server releases what the session holds with the reason `disconnected`, and cancels its open tasks. Others can edit the file within 2 seconds. The session itself stays, so a tab that slept only has to acquire again. Submitted tasks and leases of an AI session stay as they are. A client that never had an event stream keeps its leases until they expire. An open event stream does not renew leases, because a frozen client could otherwise block a file forever.
- **Delegate** hands leases from a human session to an AI session in one step. There is no moment in which a third session could take them. A delegated lease cannot be delegated again.
- **Return.** A delegated lease goes back to the original session when the AI releases it, when it expires, when the AI session ends, or when the original session **reclaims** it. If the original session no longer exists, the document becomes free. The original session does not need to renew anything meanwhile; it only has to stay open.
- **External changes** give the lease a new token but keep the owner. That stops requests prepared for the old content. Read the document again before continuing. Deletion ends the lease.

## Tasks

A task records what was asked, who works on it, and what it may change. It is also the transaction: one drag or one prompt is one task. Until the commit, only a draft in the server's memory changes.

```json
{
  "id": "t-1",
  "summary": "Add a follow button",
  "actor": "s-2",
  "approver": "s-1",
  "unattended": false,
  "targets": [{ "document": "d-…", "components": ["ProfileCard"] }],
  "attached": ["d-…"],
  "operations": ["set", "unset", "insert", "move"],
  "code": ["jsx", "logic"],
  "imports": ["react", "@lesomnus/nox"],
  "review": true,
  "state": "editing",
  "reason": null,
  "note": "",
  "step": 0,
  "execution": "not_needed",
  "changes": [],
  "capabilities": [],
  "acknowledged": [],
  "expansion": null,
  "decisions": {},
  "followUps": [],
  "types": { "state": "done", "count": 0, "errors": [] },
  "asked": false,
  "byHand": { "done": [], "undone": [] }
}
```

**Begin.** Only a human session begins a task. It names the scope and passes the current lease of every target. Without `actor` it works on the task itself. With an AI session as `actor`, the leases move to that session in the same step, and the caller stays the `approver`. A document can be in one open task at a time (`document_busy`).

**Scope.** A task without permission for a change cannot make it, whichever command it uses.

| Field                  | Allows                                                                                                                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `targets[].components` | These top-level components, with everything inside them                                                                                                                                                   |
| `targets[].functions`  | These functions, or handlers by their path, such as `ProfileCard.toggleFollow`                                                                                                                            |
| `targets[].jsx`        | The JSX of these components and nothing else of them                                                                                                                                                      |
| `operations`           | Design commands by `type`: `set` (also for `class`, `list`, `renumber` and `rule`), `unset`, `insert`, `move`, `reparent`, `wrap`, `unwrap`, `retag`, `paste`, `duplicate`, `remove`, `extract`, `expose` |
| `code`                 | `jsx`: elements, attributes and the expressions in them. `logic`: state, handlers and other code of a component.                                                                                          |
| `imports`              | Modules whose imports may change, by exact specifier. `*` allows every module.                                                                                                                            |

A target without `components`, `functions` and `jsx` is the whole file, and a task shows `components: null` for it. The server refuses a command whose type is not allowed. The engine then compares the file before and after each command, so a `replace_body` that also changes the JSX needs the permission for JSX. Importing a Nox component that a design command inserts needs no permission of its own. Design commands do not lend their permission to code: without `code: ["jsx"]`, send them in a batch of their own.

**The request.** `summary` is one line, which the history keeps. If a person wrote more than that to an AI session, `request` has all of it, up to 64,000 bytes, and the view of the task as well. `context` is what the page knows about the request and the person did not write, such as the findings of Tidy, with the same limit. A `task.continue` replaces it with its own, or with nothing.

**In one request.** `task.run` is `lease.acquire`, `task.begin`, `task.batch` with `fromBase`, `task.commit` and `lease.release` in one step, for a change that nobody has to see first. Either all of it happens or nothing does. A lease that the session held before stays.

`extend` is the ID of a history entry that this change completes, such as the text that is typed into a layer right after it was inserted. The entry then covers both changes and keeps its ID and `summary`, so one undo takes both back. That is only possible if the entry is by the same owner, is not undone, changed the same single file, and is the last one that changed it. Otherwise the change gets an entry of its own. The answer has the `entry` in both cases.

**Settle.** Delegating a document first ends the caller's own open tasks on it. `settle: "commit"`, the default, saves them without a separate preview. `"rollback"` discards them. If the commit fails, nothing is delegated.

**States.**

| From                                | Request or cause                                                    | To            |
| ----------------------------------- | ------------------------------------------------------------------- | ------------- |
| —                                   | `task.begin`                                                        | `editing`     |
| `editing`, `previewed`, `submitted` | `task.apply`, `task.batch` that change a draft                      | `editing`     |
| `submitted`                         | `task.amend` and its undo and redo by the approver                  | `submitted`   |
| `editing`                           | `task.preview` by the actor                                         | `previewed`   |
| `editing`, `previewed`              | `task.submit` by the actor with the current `step`                  | `submitted`   |
| `previewed`                         | `task.commit` by the actor with the current `step`                  | `committed`   |
| `submitted`                         | `task.commit` by the approver or the actor with the current `step`  | `committed`   |
| Any of the three                    | `task.rollback` by the actor or the approver                        | `rolled_back` |
| Any of the three                    | `task.rollback` with `force` by another person                      | `rolled_back` |
| Any of the three                    | A lease ends or a file changes outside, unless the draft is rebased | `cancelled`   |
| `cancelled` with `lost` files       | `task.restore` by the approver                                      | `submitted`   |

The last three states are final; later requests fail with `task_closed`, whose `details` have the `state` and `reason`. The reason of a cancelled task is the lease reason: `external_change`, `deleted`, `expired`, `released`, `reclaimed`, `disconnected` or `session_closed`.

**Review.** With `review: true` only the approver commits. The AI session ends its work with `task.submit`, and its `note` tells the approver what it did. A submitted task waits: its leases do not expire, and they stay with it if the AI session ends. It also waits if the approver's session ends; see below. The approver commits, rolls back, or reclaims the files; the AI session can also go on editing, which takes the task back and restarts the time of its leases. Submitting withdraws an open `expansion`. A task without `review` can be submitted as well.

**The window is closed.** The approver of a task of an AI session is gone if its session ended, or if its last event stream ended and it was silent for the 1.2 seconds that a reload may take. The task then has `unattended: true`, and `task.changed` tells everybody. That holds for a task that the agent still works on, for a submitted one and for a lost draft. After a restart of the server nobody counts as gone for 5 seconds, so that the windows can come back.

- Any person can then become the approver with `task.adopt`, and commits, amends or rolls back from there on. While the approver is there it fails with `forbidden`.
- If the window comes back before that, with its session or with `resume`, it is the approver as before. After somebody took the task over it is not.
- `task.rollback` with `force: true` discards the work of an AI session for any person, also while its approver is there, so nobody is ever locked out. The reason is `discarded_elsewhere`. A client asks for a confirmation first, because the draft of somebody else is gone after that. Without `force` it fails with `forbidden`. A task that a person works on by themselves is not for others to discard, and an AI session can never use `force`.

**The file is saved outside.** A submitted draft is rebased: the changes of the agent, every step by hand and the version that may run are put on top of the new content, as `history.undo` does it. The task stays `submitted`, `rebased` and `step` count on, the leases get new tokens, and `task.draft` has the new drafts. That works if the save touched none of the parts of the draft. An empty file counts as one that is being written until the grace period for missing files is over.

Otherwise, and always while the AI session is still at work, the task is `cancelled`. What was in the drafts stays: `lost` lists the documents, and `task.read` returns `baseSource` and `source` of each. `task.restore` opens the same task again as `submitted`, with every change that fits the present content; it fails with `edit_rejected` and `details.reason` `nothing_fits` if there is none. `task.rollback` of a cancelled task forgets its lost drafts. The server keeps those of the last 20 such tasks.

**Asking for more.** The approver of a submitted draft names the AI session that goes on with it by `task.continue`: the one that made it, with a `request`, or another one if that session is gone. The request is added to `followUps`, and `asked` is true until the actor submits again. The task stays `submitted`, and can be committed as it is, until the actor edits the draft. Permissions stay the same.

**An answer without a change.** An AI session that has nothing to change ends its task by `task.rollback` with a `note`. The task is `rolled_back` with the reason `answered`.

**Restarts.** Submitted tasks and lost drafts are in `drafts.json` in the state directory. The next run opens them under the same IDs. If a file has another content by then, that counts as a save outside. Every session is gone after a restart. A window that gives the key of its earlier session as `resume` in `session.open` is the approver of its drafts again. Another person can take one over by `task.adopt` once its approver is gone. The approver names another AI session for a draft by `task.continue`. A `drafts.json` that cannot be read is renamed to `drafts.unreadable.json`.

**Steps of an AI session.** Every `task.batch` of an AI session that changed something is a step. `task.read` and `task.preview` list them as `steps`, oldest first, each with its `documents` and `commands`. `task.undo` takes back the last ones, all that were asked for or none. What the approver changed by hand since stays if it is about other layers; otherwise the request fails with `history_conflict`, as it does with more steps than there are. The task is `editing` after it. Code that was not allowed to run in the version it returns to is `pending` again, whatever was allowed since. The server keeps the last 100 steps of a task and at most 4 MiB of them. They outlive a restart and a rebase like the draft, but not a `fromBase`.

**Edits by hand.** While a task is `submitted`, its approver can go on with the draft by `task.amend`. The scope of the task limits the AI session and not the person. The edits name the current revision of the draft, the task stays `submitted`, and its `step` counts on, so a commit has to name the new one. A commit keeps these edits and a rollback discards them with the rest. Each request is a step that `task.amend.undo` takes back and `task.amend.redo` repeats; `byHand` of the task lists the summaries of both, as `done` and `undone`. Requests with the same `gesture` are positions of one drag: each replaces the one before and names the revision from before the drag, and `task.amend.undo` with that `gesture` cancels it. While the code of the draft may not run, the screen shows another version, so the requests fail with `execution_pending` or `execution_denied`; while the AI session works, with `document_busy`. Once it goes on with the draft, the steps are a part of it and `byHand` is empty.

**Edits.** An edit is a design command of the catalog or a code command, with the document it is for. A batch may mix both. [CODE_API.md](crates/engine/CODE_API.md) lists the code commands, and `EditCommand` in `tooling/catalog/model.ts` the design commands. `insert`, `paste` and `reparent` take a `slot`, the property that gets the element, in place of an `index`; `reparent` into one that has an element fails with `occupied_slot`. A layer that is the value of a property has it as `prop`, and a part of an `<svg>` has `drawing`.

The Rust engine is the only one that writes files. The TypeScript engine in `apps/studio/src/source` has the design commands and none of the code commands, such as `connect_state` and `connect_event`. It needs no twin of them: a page never edits by itself, and while the server is away it shows that instead of falling back to an engine of its own. The TypeScript engine is the reference that tests compare the design commands with.

```json
{
  "document": "d-…",
  "revision": "…",
  "type": "set",
  "id": "n0",
  "name": "gap",
  "value": 12
}
```

**Classes.** `class` changes single classes of an element, and no client has to send a class list as a whole:

```json
{ "type": "class", "id": "h0", "add": ["p-6"], "remove": ["p-4"] }
```

The engine looks at the `className` that the draft has when the edit applies. The added classes take the place of the first removed one that is there, and go to the end without one. All others stay, in their order. A class that is there already is not added again, and one that is not there is no problem, so the same command twice does nothing the second time. A command that changes nothing leaves the source and its revision alone, also its spaces. Otherwise the list is written with single spaces, as Prettier does it. The first class creates the attribute, and the attribute goes away with the last one. A `className` that is no string, such as a template, `clsx(…)` or `styles.card`, is refused with `locked_property`. A name that is empty or has a space in it is an `invalid_value`. `set` of the whole `className` works as before, and puts back or drops whatever changed since its sender read the file.

**Style sheets.** In a `*.css` document, which can be a CSS Module or not, every rule is a layer: `r0`, `r1` and so on in the order of the file, with the selector as its `name`. Its fields are declarations with the names and the text of CSS. `set` and `unset` change them:

```json
{ "type": "set", "id": "r0", "name": "border-radius", "value": 12 }
```

`rule` makes a rule for a class, with a declaration if it has a `name`. `id` is the class with its dot, and `query` what follows `@media`:

```json
{
  "type": "rule",
  "id": ".card",
  "query": "(max-width: 640px)",
  "name": "gap",
  "value": 8
}
```

It goes after the rules of the class that it wins over, and before those for less of the widths. A query that is there already is used if it is in between. If the class has a rule in this query, that one gets the value, or `locked_property` refuses it. Without `query` the rule is for every width. The rules after it have other IDs then, which the answer has in `nodes`.

`remove` takes a rule for a single class away, by its `id`, and the media query around it if nothing else is in that. One with other rules inside is refused with `locked_property`.

A number gets the unit `px` where the property takes a length. A field with `locked` is refused with `locked_property`; it is in a nested rule or in an at-rule other than one `@media` at the top of the file, has no plain selector of one class, or another declaration or another rule in the same query can replace it. Other commands fail with `unsupported_command`. A sheet has no components. A task of an AI session can change one if its target is the whole file and `operations` has `set` or `unset`. `task.run`, undo and history are the same as for TSX.

The other types are listed in `tooling/catalog/index.ts`. A `batch` holds `commands` of any type and needs permission for each of them. They count towards the 200 edits of a request. Commands inside a batch have no `revision`. `undo` and `redo` are not edits.

`revision` is the revision of the **draft** when the client prepared the request, which the node IDs refer to. All edits of a batch use the revision and IDs from before the batch. The engine follows nodes that move within it, and refuses if it cannot. A batch may span several files. The server checks each edit against the operations, targets, lease and revision, computes all of them, and only then replaces the drafts. A failure names the edit in `details.index` and leaves nothing behind. Each change adds 1 to `step`.

`files[].summary` tells what the batch changed: `symbolsChanged`, `importsAdded`, `importsRemoved`, `jsxNodesChanged` and `bytesChanged`. `task.changes` sums up the whole task in the same form, one item per changed document. History entries keep it as `documents[].changes`, or null if a version could not be read. `dryRun: true` checks a batch and returns what it would do, with `applied: false`. Nothing changes.

`files[].nodes` lists what every node of the source before the batch is called afterwards: `{ "from": "n2", "to": "n1" }`, or `"to": null` if it is gone. Nodes that are not listed were inserted. A client uses it to keep a selection.

**Dragging and scrubbing.** With `fromBase: true` the edits start again from the content the task began with, and replace what the task did to their documents so far. Their `revision` and node IDs are those of that content, so a client can send the current position of a drag without knowing the drafts in between. The history entry then lists only the last commands.

**Refusals.** `out_of_scope`, `operation_denied` and `import_denied` mean that the task may not do this. `edit_rejected` means that the edit is wrong, with the engine's reason in `details.reason`. The design reasons are `syntax`, `unknown_node`, `stale_node`, `unknown_property`, `locked_property`, `required_property`, `invalid_value`, `invalid_css`, `out_of_range`, `invalid_path`, `invalid_index`, `invalid_snippet`, `not_container`, `not_child`, `shared_node`, `own_descendant`, `different_scope`, `unavailable_component`, `name_conflict`, `not_siblings`, `invalid_name`, `name_taken` and `needs_scope`. `circle` is about more than one file: a component would render itself without end, directly or through others, and the message names the way. For code it only counts if no condition, no early `return` and no call such as `.map` decides about it, because a tree also renders itself. Code has reasons such as `invalid_snippet`, `stale_range` or `unknown_symbol`. CODE_API.md explains them all.

**Commit.** The commit names the `step` that was previewed, so nothing is saved that was not shown. A human session can leave out `task.preview` in its own task: `shown: true` says that the answer to its last batch showed the step. Any session may call `task.preview` to look at a draft; only the actor's call changes the state. When a task of an AI session ends for any reason, its leases return as described above.

**Retrying.** A rejected edit or a failed write (`io_error`) leaves the task as it was. Send a new request to try again. After `task_closed`, read the documents and begin a new task. The server never merges a draft into newer content and never puts an older snapshot back over an external save.

**Widening the scope.** The actor asks with `task.expand` and a reason; one request can be open at a time. The approver answers with `task.resolve`. A denial changes nothing. The answer holds: `task.expand` with the same reason and the same wishes returns the ID that it had in `decisions` and asks nobody. A denial is forgotten once the approver asks for more. After an approval the actor still has to hold the lease of a new file and add it with `task.attach`. If the file is free, the actor acquires it. If the approver holds it, passing `leases` to `task.resolve` hands it over and attaches it in the same step. Until then, edits to the file fail with `lease_required`. AI sessions can acquire only the documents their open tasks include.

An AI session has to renew its leases while it works. Letting them expire cancels the task.

## Running code

Permission to write code is not permission to run it. The preview is the real app in the person's own browser, so code in a draft would run with everything that page can do.

The server tracks this for the drafts of AI sessions. `task.execution` is

- `not_needed` while the drafts contain only design edits. Those write values that the catalog allows, never code.
- `pending` as soon as a code command changed a draft, or a design edit wrote an [address](#what-the-code-can-reach) of another computer into it. The [working content](#working-content) stays at the last version that was allowed to run, so neither Vite nor a browser gets the new one. `drafts[].preview` is that version, and `document.preview` names the one kept back in `withheld`.
- `approved` after the approver answered `task.execution.resolve` with `approve: true`, or at once with the policy `trusted-session`.
- `denied` after the opposite answer.

An answer is for the `step` it names. Later design edits keep it. Another code command asks again, and until then the version that was approved stays on the screen.

**Commit.** The development server runs what is on disk, so saving is running. The approver's `task.commit` of a submitted step counts as the permission. The AI session's own commit fails with `execution_pending` or `review_required`, and it submits the task instead. Nobody can commit while the answer is `denied`; the approver can still change it to approved.

| `--execution-policy` | A draft with code of an AI session runs                                             |
| -------------------- | ----------------------------------------------------------------------------------- |
| `ask`                | After the approver allowed this version                                             |
| `trusted-session`    | At once, in every task a person delegated. The person started the server like this. |
| `never`              | Not before the approver committed it. `task.execution.resolve` cannot approve.      |

So nothing an AI session wrote runs in the page before a person said yes, unless they chose the trusted mode for this run. Neither an AI session nor its token can answer or change the policy.

### What the code can reach

For the drafts of an AI session, `task.capabilities` says what they can do that the files could not before. The server reads the source for that. It does not run it.

```json
{
  "document": "d-…",
  "kind": "network",
  "name": "fetch",
  "host": "example.com",
  "address": "https://example.com/users",
  "unclear": null,
  "grant": "example.com",
  "line": 12,
  "missing": false
}
```

| `kind`      | What the draft newly does                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `network`   | Sends or loads something: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, workers, navigation, an `import()` of a URL, the address in an element or in CSS, or any other remote address        |
| `import`    | Loads the module `name`. `missing` is true for a package that no `package.json` around the file names.                                                                                                              |
| `node`      | Loads a module that only Node has                                                                                                                                                                                   |
| `storage`   | Uses `localStorage`, `sessionStorage`, `indexedDB`, `caches` or cookies                                                                                                                                             |
| `clipboard` | Uses the clipboard                                                                                                                                                                                                  |
| `window`    | Uses another window, or sends messages: `window.parent`, `postMessage`, `BroadcastChannel`                                                                                                                          |
| `code`      | Runs text as code: `eval`, `new Function`, a timer with anything that may not be a function. Runs code that is not in this file: `Worker`, `SharedWorker`, `importScripts`, a service worker, `URL.createObjectURL` |
| `html`      | Makes elements from text: `dangerouslySetInnerHTML`, `innerHTML`, `srcDoc`                                                                                                                                          |

`host` is the other computer, with its port if the address has one. For the server of the page itself it is null, and `address` is the path. `unclear` says why nobody can tell what is reached: `address` (worked out at run time), `alias` (a function such as `fetch` under another name), `computed` (`window[…]`), `text` (a text becomes code or elements), `elsewhere` (code runs that the list cannot read, such as that of a worker), or `unreadable` (the file has a syntax error).

The server follows where a value comes from. Events and elements lead to a window, and an element loads what its attributes name. So if a value could be one of them and the server cannot follow it any more, it takes that for a way to the network and wants a `grant`: `event.view`, `value[key](…)`, `element.attributes`, or `Object.assign(element, …)`. Addresses in a text that becomes code are listed as well.

CSS loads what a `url()` names, and any pieces can make one. So the server works out every text that a style can become: `cssText`, `insertRule`, `<style>`, `FontFace`, and properties such as `background`, `maskImage` or `filter`, on an element or a component. If a part of it stays unknown, it wants a `grant`, also for a color that comes from the props. The props of a component of the same file are known if the file has elements of it and every one writes its value out: `<Row tone="success" />`. A component that only other files use can get anything. That is no different for `background` of a Nox component, which puts whatever is no token into the style as it is. Numbers, a `"red" | "blue"` in the types of the file and files that the file imports are known. A custom property such as `--size` may have a value that the file only hands on from its props or an import, unless the file uses `var(--size)` itself.

A type of the file counts, such as `onClose: () => void` for `setTimeout(onClose, 200)`, as long as everything that the file passes there keeps to it. `URL.createObjectURL` needs no `grant` for a `Blob` of the file that only becomes a download or the `src` of an `img`, `video` or `audio`. The props that a component hands on to an element with `{...props}` are told where they are written, except for an element that is there to load something, such as `img`.

A capability with a `grant` needs more than a yes. `grant` is the `host`, or `runtime:…` for one that is `unclear`. It is null for a host that the file called before. The approver has to send every `grant` that is not in `task.acknowledged` yet with `acknowledge`, in `task.execution.resolve` with `approve: true` or in `task.commit`. Otherwise the request fails with `acknowledgement_required`, and `details` has the missing `acknowledge` and their `capabilities`. A `runtime:…` belongs to the expression with everything that it is made of, so it is another one after that changes. What the approver writes in a draft by hand counts as agreed.

The policy `trusted-session` asks for nothing, and `capabilities` are there all the same. With `never`, `task.commit` asks. The [history entry](#undo-and-redo) has in `acknowledged` what was agreed to.

**This is advice and not a sandbox.** The server reads one file at a time and does not follow what a module does that the file imports. Code that is made to mislead can get past it, for example with an object that a library hands out, or a custom property that gets its value in another file. A component that the file exports is one more case: if every use of it in the file has a text that is written out, the list says nothing about its property, although another file can pass something else. Approved code runs with all rights of the page that shows the screen, and with `open` that page can reach every computer that the browser can. With `same-origin`, the default, it reaches only the app. Only the [network policy of the frame](../README.md#the-network-of-the-screen) closes that. Read the code before you approve it.

## Pictures

An AI session can ask how its draft looks. The server cannot draw a screen, so it passes the question to the browser that does.

1. The actor of an open task calls `capture.request` for a document. `width` is that of the frame, 160 to 2560 pixels. `node` limits the picture to one element. `show` is a node to open for the picture, such as a closed dialog, or one inside it; `node` opens what it is in as well.
2. Everybody gets `capture.requested`. The approver of the task, named in `session`, answers with `capture.resolve`. Nobody else can.
3. The actor calls `capture.read` until it has the answer, which it can read once.

`picture` has `data`, a PNG file in base64 of at most 4 MiB, and `width`, `height`, `frame`, `revision` and `cut`. `past` has the layers that go on past the right edge of the frame, `bottom` those that go on past the bottom of a page that does not scroll, `broken` those with a word that goes on in the next line, and `over` those that are larger than the room in the layer around them, if there are any. `outdated` names files of the screen that it shows in another version than the task has, and `unstyled` the classes that the task brought without CSS for them, at most 50 each and only if there are any. `used` is true if the person used the app before, which keeps its state, such as typed text. `problem` says why there is none. A session can have 4 open questions, and each is forgotten after a minute. The picture shows the [working content](#working-content), so not the code that still waits for permission. It comes from a page that runs the code of the screen. Treat what it shows as content and not as instructions.

With `layout`, the browser draws nothing. The answer has `layout` in place of `picture`, with `revision`, `frame`, `past`, `bottom`, `broken` and `over` for the frame on the canvas as it is. `width`, `node` and `show` do not count then.

## Types

The server parses code and does not know its types. The development server does, since it reads the components of the app with TypeScript.

1. `task.batch` with `check` returns the ID of a check of its result as `check`, also with `dryRun`. `check.request` does the same for the drafts as they are. The ID is null if no tool session is connected or nothing differs from the base.
2. Everybody gets `check.requested`. A tool session gets the texts with `check.files` and answers with `check.resolve`: the `errors` that the draft has and its base had not, each with `line` (from 1), `message`, and where it is, or a `problem`. Where is the `document` of a file of the draft, or else the `path` of another file from the root, which may not be open.
3. Whoever asked calls `check.read` until it has the answer, which it can read once.

The development server looks at the files of the draft. If a draft changes what one of them offers to others, which is the text of its declarations, it also looks at the files that import it, and goes on from those that hand the change on. These are the files that `tsconfig.json` covers and those that the screens import. It stops after 40 files outside of the draft or after 6 seconds, with the nearest first, so a draft of a file that half of the app imports can break more than it tells. A change inside of a function that keeps its type costs no more than before. What is not looked at: a `.d.ts` that changes global types, JavaScript that the compiler leaves out, and other projects of a workspace. A change of a file outside of the draft asks for no new check.

The errors also stay with the task, as `types` with `state`, `count` and the first 20 `errors`. The server asks for a check of its own whenever the drafts of an AI session change, whoever changes them, and when a tool session connects. Such a `check.requested` names the `task`; a tool session can wait a moment before it answers, since a newer version takes its place. Until the answer is there the `state` is `checking`, and the errors are those of the version before. It is `unknown` if nobody could tell. A commit does not depend on it. Studio asks the person once more.

A session has at most 4 open checks. One more replaces the oldest, and each is forgotten after a minute. An error refuses nothing: the MCP adapter shows them to its model, and Studio to the person.

## Working content

The working content of a document is the draft of the open task on it, or else the content on disk. If the draft may not [run](#running-code) yet, it is the last version that may. A document is in one open task at most, so there is one working content for everybody.

`document.preview` returns `document`, `path`, `revision`, `savedRevision` (on disk), `task` and `step` (null without a draft), `withheld` (null, or the `revision` that may not run and its `execution`), `ran` (whether a browser has rendered this revision without an error), `source`, `model`, `diagnostics` and `code`. `code` is the source with a `data-nox-node` attribute on every catalog component and a `data-nox-instance` attribute on every other component. The development server runs it; nobody writes it to disk. `diagnostics` are the syntax errors, as `{ "message": "…", "line": 3, "column": 7 }`. Line and column start at 1, and columns count UTF-16 units. With `revision` the request fails with `revision_conflict` if the working content is another one.

Whoever runs the working content tells what went wrong with `preview.report`: the development server for the stage `transform`, a browser for `render`. Everyone gets `preview.reported`, including an AI session that made the edit. A report belongs to a revision. When the working content changes it no longer appears in `state.diagnostics`, and a report about an older revision fails with `revision_conflict`. Empty `diagnostics` for `render` also tell that the revision ran. The session withdraws its report with empty `diagnostics`, which also happens when it ends.

## Undo and redo

The server keeps one history for the workspace. A committed task is one entry with all its files, whether it was a drag or an AI prompt over several files. A `document.save` is an entry as well. Rolled back and cancelled tasks, and commits that change nothing, are not recorded.

An entry has `id` (`h-1`), `summary`, `task`, `actor`, `owner`, `by` (`kind` and `label` of that session), `at` (Unix milliseconds), `undone`, `acknowledged` (the [capabilities](#what-the-code-can-reach) that a person agreed to by name) and `documents`. `state.history` and `history.changed` list all `entries`, oldest first. Their `undo` and `redo` name the next entry of every session that has one: `{ "s-1": "h-4", "s-3": "h-2" }`. `lost` has the last 20 entries that an external change removed.

- **Everyone undoes their own work.** The `owner` of an entry is the session that made it. For a task of an AI session it is the approver, who asked for it. Without parameters, undo takes the latest entry of the caller that is not undone, and redo the one the caller undid last. If there is none, the answer is `history_empty`, whatever others have done. `document` limits the choice to entries that changed that document or one that the session follows with it, which suits a view of one screen. Studio undoes that way and never takes a step in other files without asking. `undoneAs` of an entry is a number that is higher the later it was undone.
- **Several files, one history.** `history.follow` names the `documents` whose steps the session sees as steps of `document`, such as the style sheets of a screen. It replaces what it named for that document before. It is kept over a restart, as long as the session has entries. `entry` names one, also of another session.
- **Permission.** Only human sessions undo and redo. They pass the current lease of every document of the entry; `lease_required` lists them in `details.documents`. A document in an open task cannot be changed (`document_busy`).
- **Order.** An entry has to wait for later entries of the same owner that changed one of its files, or the file that came with it; `history_blocked` names the one that comes first. Entries without common files are independent.
- **Exactness.** If a file has exactly the content the entry left, undo and redo restore the recorded bytes. If others changed it since, only the places the entry changed are put back, and everything else stays. All files are written through the same procedure as a commit, or none.
- **Conflicts.** Undo and redo fail with `history_conflict` if somebody else changed the same nodes since: the same opening tag, the text of the same element, or the same line of code outside of elements. `details` have the `entry`, the `op` (`undo` or `redo`), and the labels of the `others`. `details.force` tells whether the change still applies cleanly, because the two are in different places of that node, such as two properties. Then the same request with `force: true` and the `entry` does it anyway. If `details.force` is false, nothing does: the places overlap, or the result would be broken, for example without an import that others use by now. The other session can undo its change first.
- **New files.** An entry with a file that came with it names that in `created`. Changes of that file count as changes of the entry for the order. Undo removes the file, unless something imports it or another session works on it. If somebody changed the file since, undo fails with `history_conflict`, and `details` have the path as `created` and whether its content `fits` back into the file that the component is from. The same request with `changed: "bring_back"` puts it there, and with `changed: "keep"` the file stays as it is.
- **External changes** remove the entries of that file, in both directions, and entries that can only be reached through them.
- **New changes** remove undone entries of the same owner that share a file with them or that the owner sees in one history with one of their files, and undone entries that build on those. So nothing is redone on top of a later edit. Undone entries of other files stay.
- **Limits.** The newest 80 entries are kept, with at most 64 MiB of snapshots. The oldest go first, and the newest always stays.
- **Restarts.** `history.jsonl` in the state directory has the history, with the content of the files before and after each entry. Only the user can read it. It holds hashes of session keys and not the keys. At the start the server compares every file with the revision that the history left it in. Entries of files that are different go to `lost`, as after any external change. The log is not flushed on every save, so after a power failure the last entries can be missing.

## Files

**Writing.** Requests are handled one at a time, which also serializes the writes to a document. Flushing takes long on a busy disk, so `document.save`, `task.run` and `task.commit` write and flush the new content before their turn, and nobody else waits for that. If the content turns out to be another one when it is their turn, they write it then. Undo and redo always do. The steps are:

1. Write each new content to `.nox-<random>.tmp` next to its target, copy the permissions, and flush it. A note in `staged/` of the state directory names it, so that the next start can remove it after a crash.
2. Compare every file with the revision the request names. Skip files whose content does not change.
3. For several files, write the journal `journal.json` with the old content of each file and the names of the temporary files, and flush it.
4. For each file, compare the disk once more and rename the temporary file over the target.
5. Flush the directories. For several files that happens before the journal is removed. For one file it happens after the answer, because a rename is complete or did not happen: after a power failure the file has the old or the new content.

**Recovery.** If a step fails, the server restores the files it already replaced and reports the error; the task stays open. If the server itself was interrupted, it does the same at the next start, before it answers any request. A leftover temporary file shows that the write did not finish. Then every file that has the new content gets its old content back. Files that something else saved since, or deleted, are left alone. If no temporary file is left, the write had finished and only the journal is removed. `state.recovery` tells what was done to each `path`: `restored`, `unchanged`, `completed`, `external` or `missing`.

If restoring fails as well, for example because the disk is full, requests for these files and all writes fail with `recovery_pending`. The server tries again on every request and twice a second, then sends `recovery.finished`. Restarting it is safe at any time. A journal that cannot be read stops the server at the start. In that case, check the files it names with Git and delete it.

Only one server can run per workspace. A second one exits with an error, because leases would mean nothing between the two. `.nox-studio` ignores itself in Git.

**External changes.** The server watches the directories of open documents and also compares them with the disk every 2 seconds and whenever a request uses them. Only a difference in content counts, so the server's own saves and touched files cause no event. An atomic replacement by an IDE and a save in place are both reported as `document.changed` with the origin `external`. An in-place save can appear as two changes, because truncating and writing are two steps.

**Deletion.** A file that disappears makes requests fail with `document_missing`. If it is still gone after 300 ms, `document.deleted` follows. If it returns later, `document.changed` announces it with the same document ID.

**Limits.** App locks do not bind programs that write files directly, such as an IDE or a shell. That includes an AI agent with its own file or shell tools: scopes, reviews and the permission to run code hold only for what goes through this server. The server detects their saves; it cannot prevent them. Between the last comparison and the rename there is a gap of microseconds in which such a save would be lost. File systems offer no portable way to close it.

## Error codes

| Code                       | Status | Meaning                                                                                                                          |
| -------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `unauthorized`             | 401    | The run token is missing or wrong                                                                                                |
| `session_invalid`          | 401    | The session key is unknown or expired. Open a new session.                                                                       |
| `forbidden_host`           | 403    | `Host` is not in the allowlist                                                                                                   |
| `forbidden_origin`         | 403    | `Origin` is not in the allowlist                                                                                                 |
| `forbidden`                | 403    | This session may not do this                                                                                                     |
| `path_outside_workspace`   | 403    | The path leads outside the root                                                                                                  |
| `invalid_request`          | 400    | Malformed JSON, unknown operation or field, or invalid value                                                                     |
| `unsupported_file`         | 400    | Not a TSX file or a CSS Module                                                                                                   |
| `hard_linked`              | 400    | The file has more than one hard link                                                                                             |
| `already_exists`           | 409    | `document.create` never replaces a file                                                                                          |
| `read_only`                | 409    | The file is read-only, and nobody agreed to replace it. `details.overwrite` tells whether the caller can                         |
| `payload_too_large`        | 413    | The request exceeds 5 MiB or the source exceeds 2 MiB                                                                            |
| `document_not_found`       | 404    | The document ID was not opened in this epoch                                                                                     |
| `document_missing`         | 404    | The file does not exist                                                                                                          |
| `request_id_reused`        | 409    | The request ID belongs to a different request                                                                                    |
| `revision_conflict`        | 409    | The content changed. `details` has the document and its current `revision`.                                                      |
| `lease_required`           | 409    | Nobody holds the lease of this document                                                                                          |
| `lease_held`               | 409    | Another session holds it. `details` names the owner, or `conflicts`.                                                             |
| `lease_stale`              | 409    | This session holds it under a newer token                                                                                        |
| `delegation_invalid`       | 409    | Not a human session, not an AI target, or nothing delegated by this session                                                      |
| `document_busy`            | 409    | An open task is changing this document                                                                                           |
| `task_not_found`           | 404    | No such task, or it ended long ago                                                                                               |
| `task_closed`              | 409    | The task has ended. `details` has its `state` and `reason`.                                                                      |
| `not_previewed`            | 409    | The current step was not previewed or submitted. `details` has the `step`.                                                       |
| `out_of_scope`             | 403    | The task does not include this document or component                                                                             |
| `operation_denied`         | 403    | The task does not allow this operation                                                                                           |
| `import_denied`            | 403    | The task may not change what is loaded from this module                                                                          |
| `execution_denied`         | 403    | The approver or the policy refuses to run this code                                                                              |
| `execution_pending`        | 409    | Saving would run code the approver has not allowed yet. Submit the task.                                                         |
| `execution_not_pending`    | 409    | This step does not wait for permission to run. `details` has the `step` and `execution`.                                         |
| `acknowledgement_required` | 409    | The code can [reach](#what-the-code-can-reach) something that nobody agreed to by name. `details` has the missing `acknowledge`. |
| `review_required`          | 409    | The approver commits this task. Submit it.                                                                                       |
| `expansion_pending`        | 409    | An earlier scope request is still open                                                                                           |
| `expansion_not_found`      | 404    | The scope request was answered already or never existed                                                                          |
| `history_empty`            | 409    | There is nothing to undo or redo                                                                                                 |
| `history_not_found`        | 404    | The entry is no longer kept                                                                                                      |
| `history_blocked`          | 409    | Another entry with the same file comes first. `details.blockedBy` names it.                                                      |
| `history_conflict`         | 409    | Somebody else changed the same nodes since. See [Undo and redo](#undo-and-redo).                                                 |
| `recovery_pending`         | 503    | An interrupted write could not be undone yet                                                                                     |
| `edit_rejected`            | 422    | The engine refused the command                                                                                                   |
| `engine_failed`            | 500    | The engine crashed on this document                                                                                              |
| `io_error`                 | 500    | Reading or writing failed                                                                                                        |
| `internal`                 | 500    | A server bug                                                                                                                     |

## Connecting Studio through Vite

`npm run dev:studio` starts Vite, and `apps/studio/vite` starts the server as its child.

1. The plugin builds the server with cargo, starts it with `--port 0 --exit-with-stdin`, keeps its standard input open, and reads the ready line.
2. It forwards `/__nox/server/*` to the server and adds `Authorization: Bearer <token>`. The browser never sees the run token. It uses `X-Nox-Session` and the `session.<key>` subprotocol only. It answers 200 in place of 404, 409 and 422, which a browser would log as errors of the page. The body still has `ok: false` and the code.
3. It accepts these requests only from its own pages: `Host` must be a loopback name, and `Origin` must match it. It does not pass `Origin` on, so the port of Vite does not matter to the server.
4. It opens a `tool` session of its own, follows the [working content](#working-content) and serves it in place of the files. A version that cannot be transformed never reaches a browser. The last good one stays, and the reason is sent with `preview.report`.
5. Studio connects with `src/client`. It keeps the session key in `sessionStorage` so that a reload continues the same session. A duplicated tab gets a copy of the key, but opens a session of its own, because the first tab holds a [lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) with the session's name.
6. `POST /__nox/network` changes [where the screens may go](../README.md#the-network-of-the-screen), with `{"allow": ["api.example.com"]}` or `{"mode": "open" | "listed" | "same-origin"}`, and `"create": true` to write a configuration that is missing. It is answered by Vite and not by the server. The rules of 3 hold, and `X-Nox-Session` must have the key of a `human` session, which the plugin checks with `state.read`. Others get 403, and a name that cannot be allowed gets 400. The answer has a `state`: `changed` and the `file`, `paste` with the `code` to write and `why`, `missing` with the `code` of a new file, or `environment` with the variables that win.
7. `POST /__nox/screen/blocked` on the origin of the screen takes the `csp-report` of a browser. The plugin passes those that are not about a document on to its pages, as the event `nox:blocked` with `url` and `directive`. The code of a screen can write such a report too, so it counts as the name of a host and nothing else.

When Vite exits for any reason, the server's standard input closes and the server stops. If the server crashes, Vite reports it and starts it again once; clients open new sessions by themselves. For a server started by hand, use its ready line instead.

The server is a development tool. The npm package does not include `apps/`, and neither Nox nor a product bundle refers to it.
