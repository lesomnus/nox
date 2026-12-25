# AI agents in Nox Studio

An AI agent works on the same documents, leases and tasks as the Studio UI. A person hands it a task. It edits a draft, the person sees the result in the running app, and one undo takes the whole task back.

## The MCP adapter

`nox-studio-mcp` (`apps/studio/server/crates/mcp`) is an MCP server on standard input and output. It connects to the edit server that `npm run dev:studio` started. It speaks MCP 2026-07-28 and the versions before it. There is no HTTP transport: every client that can reach a loopback port can start a process as well, and a process needs no further access control.

To use an agent you already have, start Studio once, which also builds the adapter. Then print the entry for the agent's configuration:

```sh
npm run --silent studio:mcp -- --config
```

For Claude Code this does the same: `claude mcp add nox-studio -- node <checkout>/apps/studio/agent/mcp.mjs`. The adapter finds the server through `agent.json` in the state directory. The configuration contains no token. Set `NOX_STUDIO_STATE_DIR` if Studio runs with another state directory.

The agent then appears in Studio as an AI session, and a person delegates a task to it. Until then it can read and nothing else.

| Tool                   | Does                                                                         |
| ---------------------- | ---------------------------------------------------------------------------- |
| `studio_task`          | Shows the task: request, scope, whether its code may run. Can wait for one.  |
| `studio_selection`     | Shows what the person selected                                               |
| `studio_documents`     | Lists open files and who edits them                                          |
| `studio_read`          | Source, layers, outline and replaceable ranges of a file, as in the draft    |
| `studio_catalog`       | Nox components, their properties, tokens and presets                         |
| `studio_edit`          | Changes one file with design and code commands, all or none                  |
| `studio_validate`      | Checks the same commands without changing anything                           |
| `studio_request_scope` | Asks the person for more files, kinds of change or imports, and waits        |
| `studio_preview`       | Tells whether the draft runs, and its problems                               |
| `studio_commit`        | Ends the task: saves it if the person allowed that, or submits it for review |
| `studio_cancel`        | Discards the task                                                            |

The resources `nox://guide`, `nox://catalog`, `nox://docs/component-composition` and `nox://docs/code-api` and the prompt `edit_nox_screen` explain the workflow and the components.

- **No tool approves anything.** The adapter has the agent token, and the edit server accepts answers about scope and execution from human sessions only.
- **A call can be repeated.** The request ID of an edit follows from the task, the draft and the commands, so the same call after a lost answer is not applied twice.
- **Leases.** The adapter renews them while the agent works. When it ends, the draft is discarded and the files return to the person at once. If it is killed, that happens when the lease expires, after at most a minute. After 10 minutes without a tool call it stops renewing. A submitted task keeps waiting for the person in all of these cases.

## What this does not control

Scopes, reviews and the permission to run code hold for what goes through the edit server. **An IDE, a shell, or an agent with its own file or shell tools writes files directly and is outside these controls.** The server notices such a save, cancels the task it collides with, and keeps the saved content. It cannot prevent it. If an agent should stay inside its scope, give it the Studio tools and no others.

The checks of an edit are not a sandbox either. See "Running code" in [PROTOCOL.md](../server/PROTOCOL.md#running-code).
