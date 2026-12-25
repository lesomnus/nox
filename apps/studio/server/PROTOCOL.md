# Nox Studio edit server protocol

Version `nox-studio.v1`. The server is the only writer of the product's TSX files among the clients that take part in Studio: the Studio UI, AI agents and IDE integrations. React and HMR stay with Vite.

## Running

`npm run dev:studio:server` at the repository root serves the checkout on `http://127.0.0.1:6011`. The first line on standard output is JSON:

```json
{
  "event": "ready",
  "url": "http://127.0.0.1:6011",
  "token": "…",
  "agentToken": "…"
}
```

`--port 0` picks a free port. `--allow-origin` and `--allow-host` extend the allowlists. `--exit-with-stdin` stops the server when its parent goes away. `NOX_STUDIO_TOKEN` and `NOX_STUDIO_AGENT_TOKEN` fix the run tokens; without them every run creates new ones.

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
- Every route except health needs a run token: `Authorization: Bearer <token>`. The **agent token** can open and use AI sessions only. Give it to AI processes, and keep the other token from them; otherwise an agent could approve its own requests as a human.
- Requests other than `session.open` need the session key: `X-Nox-Session: <key>`.
- A browser cannot set headers on a WebSocket. It offers subprotocols instead, and the server selects the first: `new WebSocket(url, ["nox-studio.v1", "token.<token>", "session.<key>"])`.

### Paths

Paths are relative to the workspace root. The server resolves aliases and symbolic links and refuses a result outside the root. It opens existing `.tsx` files only, and none in `.git`, `node_modules` or `.nox-studio`.

## Identifiers

| Name        | Form and lifetime                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `epoch`     | Random, one per server run. Sessions, leases, tasks and sequence numbers of another epoch mean nothing.    |
| Session ID  | `s-1`. Public; appears in events. The session **key** is secret and proves ownership.                      |
| Document ID | `d-` and 16 hex digits derived from the canonical path. The same after a restart and for every alias.      |
| Revision    | Lowercase hex SHA-256 of the UTF-8 content. Equal to `revision()` in `src/source/tsx.ts`.                  |
| `requestId` | Chosen by the client, 1 to 128 bytes, unique per attempt. Use a UUID.                                      |
| Task ID     | `t-1`. A task is also the transaction: it is begun, changed, previewed, and committed or rolled back once. |
| `seq`       | Event sequence number. Starts at 1 in each epoch and increases by exactly 1.                               |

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
- IDs of `session.open` are shared by all holders of the same run token. A UUID keeps two clients from receiving one session.

Reads (`state.read`, `document.read`) are always answered afresh.

### Operations

| Operation       | Parameters                           | Result                                                                  |
| --------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| `session.open`  | `kind`: `human` or `ai`, `label`     | `session`, `key`, `sessionTtlMs`                                        |
| `session.close` | —                                    | —                                                                       |
| `state.read`    | —                                    | The state of a snapshot                                                 |
| `document.open` | `path`                               | `document`: `id`, `path`, `revision`, `source` and the engine's `model` |
| `document.read` | `document`                           | The same, after checking the disk                                       |
| `document.save` | `document`, `baseRevision`, `source` | `document`, `revision`. Replaces the whole text. Human sessions only.   |

A session stays alive while it has an event stream, and otherwise for 5 minutes after its last request.

## Events

The first message on a stream is a snapshot. Every later message is an event.

```json
{ "type": "snapshot", "epoch": "…", "seq": 41, "state": { "sessions": [], "documents": [] } }
{ "type": "event", "epoch": "…", "seq": 42, "event": "document.changed", "data": {} }
```

- Every client gets the same events in the same order. An event is issued after its change took effect.
- The snapshot and the subscription are taken together, so the first event has the snapshot's `seq` plus 1.
- **Reconnecting** starts from a new snapshot. The server does not replay missed events. Replace the local state with the snapshot instead of merging it.
- A client that reads too slowly gets a new snapshot in the middle of the stream. Handle a snapshot at any time.

| Event              | Data                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `session.opened`   | `session`: `id`, `kind`, `label`, `connected`                                                     |
| `session.changed`  | `session`. A stream connected or disconnected.                                                    |
| `session.closed`   | `session` (ID), `reason`: `closed` or `expired`                                                   |
| `document.opened`  | `document`: `id`, `path`, `revision`, `source`                                                    |
| `document.changed` | `document`, `previousRevision`, `origin`. `origin.kind` is `save` (with `session`) or `external`. |

## Error codes

| Code                     | Status | Meaning                                                                     |
| ------------------------ | ------ | --------------------------------------------------------------------------- |
| `unauthorized`           | 401    | The run token is missing or wrong                                           |
| `session_invalid`        | 401    | The session key is unknown or expired. Open a new session.                  |
| `forbidden_host`         | 403    | `Host` is not in the allowlist                                              |
| `forbidden_origin`       | 403    | `Origin` is not in the allowlist                                            |
| `forbidden`              | 403    | This session may not do this                                                |
| `path_outside_workspace` | 403    | The path leads outside the root                                             |
| `invalid_request`        | 400    | Malformed JSON, unknown operation or field, or invalid value                |
| `unsupported_file`       | 400    | Not an editable TSX file                                                    |
| `payload_too_large`      | 413    | The request exceeds 5 MiB or the source exceeds 2 MiB                       |
| `document_not_found`     | 404    | The document ID was not opened in this epoch                                |
| `document_missing`       | 404    | The file does not exist                                                     |
| `request_id_reused`      | 409    | The request ID belongs to a different request                               |
| `revision_conflict`      | 409    | The content changed. `details` has the document and its current `revision`. |
| `edit_rejected`          | 422    | The engine refused the command                                              |
| `engine_failed`          | 500    | The engine crashed on this document                                         |
| `io_error`               | 500    | Reading or writing failed                                                   |
| `internal`               | 500    | A server bug                                                                |

## Connecting Studio through Vite

The Vite dev server is the intended parent process, so that one command starts and stops both.

1. Vite starts the server with `--port 0 --exit-with-stdin`, keeps its standard input open, and reads the ready line.
2. Vite proxies `/__nox/server/*` to `url` and adds `Authorization: Bearer <token>`. It sets `Host` to the target (`changeOrigin: true`) and enables WebSocket proxying. The browser never sees the run token. It uses `X-Nox-Session` and the `session.<key>` subprotocol only.
3. If Vite does not run on port 6010, it passes its own origins with `--allow-origin`. Vite must check the `Origin` of proxied requests, or leave the header in place so that the server does.
4. Studio opens a `human` session, subscribes, and opens the screen's document. It keeps the session key in `sessionStorage` so that a reload continues the same session.

When Vite exits for any reason, the server's standard input closes and the server stops. For a server started by hand, use its ready line instead.

The server is a development tool. The npm package does not include `apps/`, and neither Nox nor a product bundle refers to it.
