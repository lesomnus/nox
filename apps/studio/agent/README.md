# AI agents in Nox Studio

An AI agent works on the same documents, leases and tasks as the Studio UI. A person hands it a task. It edits a draft, the person sees the result in the running app, and one undo takes the whole task back.

## The MCP adapter

`nox-studio-mcp` (`apps/studio/server/crates/mcp`) is an MCP server on standard input and output. It connects to the edit server that `npm run dev:studio` started. It speaks MCP 2026-07-28 and the versions before it. There is no HTTP transport: every client that can reach a loopback port can start a process as well, and a process needs no further access control.

To use an agent you already have, start Studio once, which also builds the adapter. Then print the entry for the agent's configuration:

```sh
npm run --silent studio:mcp -- --config
```

In an app that has Studio as a package, run `npx nox-studio mcp --config` anywhere in it. The entry names the root of the project with `--root`, so the client can start it from any directory. Without `--root` the launcher takes the nearest directory with a `nox-studio.config.*` or a `.nox-studio`, with the `root` and `stateDir` of that configuration, and otherwise this checkout.

If Studio was started with `--config <file>`, give the launcher the same file: `npx nox-studio mcp --project-config <file> --config`. The entry then has `--project-config` instead of `--root`, and the file is read at every start of the adapter. `--config` of `mcp` only means to print the entry.

For Claude Code this does the same: `claude mcp add nox-studio -- node <checkout>/apps/studio/agent/mcp.mjs --root <project> --label "Claude Code"`. The label is the name that people see in Studio. The adapter finds the server through `agent.json` in the state directory. The configuration contains no token. Set `NOX_STUDIO_STATE_DIR` if Studio runs with another state directory. Without an `agent.json` the tools answer `studio_not_running` and name the directory that they looked in.

The agent then appears in Studio as an AI session, and a person delegates a task to it. Until then it can read and nothing else.

| Tool                   | Does                                                                         |
| ---------------------- | ---------------------------------------------------------------------------- |
| `studio_task`          | Shows the task: request, scope, whether its code may run. Can wait for one.  |
| `studio_selection`     | Shows what the person selected                                               |
| `studio_documents`     | Lists open files and who edits them                                          |
| `studio_read`          | Source, layers, outline and replaceable ranges of a file, as in the draft    |
| `studio_catalog`       | Names of the components and presets, or the properties of some               |
| `studio_edit`          | Changes one file with design and code commands, all or none, or checks them  |
| `studio_undo`          | Takes back the last edits of the task                                        |
| `studio_request_scope` | Asks the person for more files, kinds of change or imports, and waits        |
| `studio_preview`       | Tells whether the draft runs, and its problems                               |
| `studio_screenshot`    | A picture of the screen or one element in the draft, at a chosen frame width |
| `studio_commit`        | Ends the task: saved, submitted for review, or with an answer and no change  |
| `studio_cancel`        | Discards the task                                                            |

The resources `nox://guide`, `nox://catalog`, `nox://docs/component-composition` and `nox://docs/code-api` and the prompt `edit_nox_screen` explain the workflow and the components.

- **Commands.** `studio_edit` takes the design commands of the [protocol](../server/PROTOCOL.md), with `path` for a part of a property, `list` for its lists, `scope` for repeated and shared elements and `renumber` for IDs that are used twice.
- **A component is one element.** `studio_read` lists the layers of the screen, and a component of the file is one of them, as it is for the person (`crates/mcp/src/opened.rs`). `component` in `studio_read` and `studio_edit` opens one. Without it, a command about its inside is refused with `inside_component`. A task that may change only one component begins there. The edit server knows nothing of this; it checks the targets of the task.
- **Answers are short.** What a tool returns stays in the conversation of the model, which pays for it again with every call. So an edit returns only the layers that changed and the node IDs that differ, a read has one line for each layer next to the source, and at most five type errors are told.
- **A refusal says what to do.** The engine says what is wrong to a person who has the element in front of them. `crates/mcp/src/refusal.rs` adds what an agent needs: which properties there are, which `scope` to name, why a rule is locked.
- **Types never stop an edit.** An edit is done before its types are checked. The adapter waits up to 12 seconds, and 3 after a check that took longer; then the answer has `"types": "not checked"`. `studio_commit` holds a result back at most twice for a request, and only for errors that it has not named before. Errors that the file had when the task began do not count.
- **The person sees the errors, too.** The edit server keeps them with the task. The review lists them, and saving a draft with errors takes a second click.
- **A refusal has two texts.** The adapter writes for its model. `toolProblem` gives the chat a few words for the person, and keeps the other text behind “What the assistant was told”.
- **Nobody is asked twice.** The edit server keeps the answers to `studio_request_scope` with the task. The same request gets the same answer, until the person asks for something new.
- **More on the same draft.** While a person reviews the draft of an external agent, their next request goes to it with `task.continue`. `studio_task` shows it in `asked_since`, and waits for it with `wait_seconds`.
- **An answer without a change.** `studio_commit` with a `note` ends a task that has no changes. The page shows the note.
- **No tool approves anything.** The adapter has the agent token, and the edit server accepts answers about scope and execution from human sessions only.
- **A call can be repeated.** The request ID of an edit follows from the task, the draft and the commands, so the same call after a lost answer is not applied twice.
- **Screenshots.** Only the browser of the person can draw the running screen, so `studio_screenshot` asks it and waits. It works while a task is open and Studio shows the file. At the width of the canvas that is what the canvas shows. At another one the page loads the screen in a second frame that nobody sees, because `below` and other scripts lay a screen out by the size it really has; what the person did in the app is not in it. It is also where a closed dialog, drawer, menu or thread opens for a picture, if `show` or `node` names it or something inside it. The picture waits until the frame has every file of the draft and rests. The result is a PNG image and its size, `frame` width and `revision`. `cut` is true if the page is higher than the 1600 pixels of the picture, and `cut_off_right` names the layers that go on past the right edge of the frame, but not what an element inside it clips or scrolls. `cut_off_bottom` names those that go on past the bottom of a page that does not scroll. New code is in it once the person let it run, which `shows_your_draft` tells. `not_your_version_of` names files of the draft that are in it in another version, and `classes_without_css` new classes that no style sheet has a rule for. With the experimental `tailwind` setting, Tailwind reads drafts as well (`vite/draft-classes.ts`). Without it, only what was saved. The code of the screen draws the picture, so it is as trustworthy as that code.
- **Layout without a picture.** After an edit that can change a size, `studio_edit` asks the browser what is wrong with the layout, at the width that the person looks at, and tells only what the edit caused (`crates/mcp/src/layout.rs`, `src/frame/problems.ts`): words that break, layers larger than the room around them, and what is cut off at the right. It gives up after 3 seconds and does not ask again until a screenshot has worked. While the code of the draft may not run, there is neither this nor a screenshot.
- **Permissions.** `studio_request_scope` answers an agent of your own after at most 50 seconds, because many clients give up on a call after a minute. It can then ask again. In the chat of Studio the call waits until the person answers or stops the turn (`crates/mcp/src/patience.rs`). `extract` needs the whole file, so `studio_edit` asks for that by itself if the task has less, and waits in the same way.
- **After a restart.** A finished draft outlives the session that made it. When the person writes the next message, the page hands the draft to the new session of the chat with `task.continue`.
- **Leases.** The adapter renews them while the agent works. When it ends, the draft is discarded and the files return to the person at once. If it is killed, that happens when the lease expires, after at most a minute. After 10 minutes without a tool call it stops renewing. A submitted task keeps waiting for the person in all of these cases.

## The chat in Studio

`runner.ts` runs one AI session per chat, next to the Vite dev server. The page delegates a task to that session. The runner then gives a model the tools above and nothing else: no shell, no files, no web. When the model is done, the task is submitted and waits for the person.

| Variable                      | Meaning                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `NOX_STUDIO_AGENT`            | `claude` (default), `codex`, `scripted` or `off`                               |
| `ANTHROPIC_API_KEY`           | Access to Claude. A Bedrock, Vertex or Foundry setup of Claude Code works too. |
| `OPENAI_API_KEY`              | Access to Codex. `CODEX_API_KEY` works too and comes first.                    |
| `OPENAI_BASE_URL`             | Another address for the requests of Codex                                      |
| `NOX_STUDIO_MODEL`            | Default: `claude-opus-5-6`, and `gpt-6.2-sol` for Codex                        |
| `NOX_STUDIO_CLAUDE_LOGIN`     | `1` uses your Claude Code login instead of a key. See below.                   |
| `NOX_STUDIO_CODEX_LOGIN`      | `1` uses your Codex login instead of a key. See below.                         |
| `NOX_STUDIO_CODEX`            | The `codex` program. Default: the one in `PATH`                                |
| `NOX_STUDIO_EXECUTION_POLICY` | `ask` (default), `trusted-session` or `never`                                  |

- **Claude** (`claude.ts`) uses the Claude Agent SDK, a development dependency that is loaded with the first chat. User settings, `CLAUDE.md`, memory, plugins and connectors are off, and the turn ends if any other tool shows up.
- **Codex** (`codex.ts`) is the `codex` program of OpenAI, which Studio does not install. See [Codex](#codex).
- **The scripted agent** (`scripted.ts`) needs no model and no network. It knows “add a follow button”, “make this section more compact”, “stack these fields below 480px”, “make the gap larger”, “… in every file”, “change the title to …”, “add a loading state”, “tidy this screen”, which does what the list with the request says, “polish this card”, which changes, adds and removes a layer and talks in between, “take a screenshot at 320”, “link it to our office”, which it answers with a question, and “load the note from https://…”, which is code with a request to that address, and does them through the same MCP tools. Use it to work on the UI and in tests.
- **What the model knows before its first call.** The system prompt has the workflow, all commands, every component with its properties, and the design tokens. A message has the screen as the draft has it: what may change, the layers with their IDs, the source, and how the file is styled (`context.ts`). A small change then needs one call instead of four. Files over 60,000 characters are left to `studio_read`. [request.txt](request.txt) is the first request as the test sees it. If you change the prompt, run `npx vitest run apps/studio/agent/claude.test.ts --update` and read the difference.
- **Thinking.** Models of the fifth generation run with `effort: "medium"` and summaries of their thinking, because that is where they say what they do between two tools. Other models keep the defaults of the SDK.
- **What is sent to the model.** The request with its pictures and what was named with `@`, the conversation, the selection, and what the tools return: source, layers, pictures of the screen and paths relative to the workspace. `claude.test.ts` checks the requests of the real SDK for the home directory, the user name, email addresses and tokens.
- **A Claude Code login adds your email address.** Claude Code tells the model the address of the logged-in account and has no setting against it. That is why Studio does not use a login unless you set `NOX_STUDIO_CLAUDE_LOGIN=1`. With a key it also hides an existing login from the SDK.

Conversations are kept as JSON in `chats` in the state directory, for the last 50 chats, with their pictures beside them. They never become part of the product.

### Codex

`NOX_STUDIO_AGENT=codex` runs `codex exec --json` once for each message, with the prompt on standard input and the Studio adapter as its only MCP server. The SDK of Codex starts the same program and brings its own copy of 417 MB (Linux, arm64), so Studio takes the one that you have: `npm install -g @openai/codex`. On Windows that is a `codex.exe` in `PATH`, or the one that `NOX_STUDIO_CODEX` names.

**This has not run against the service of OpenAI.** The arguments and events were checked with the real Codex 0.180.0, which sent its requests to a pretended model on the same machine. How well its models work with the Studio tools, a login, and the default model with your key are untested.

| Guarantee                         | Claude                                          | Codex                                                                                                                                                              |
| --------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Only the Studio tools are offered | Yes. The turn ends before the first call if not | **No.** `exec`, `wait`, `apply_patch` or `send_message_to_user_async` can still be in the list, because Codex has no switch for them. Codex does not tell the list |
| Another tool does nothing         | Refused                                         | `exec` and `wait` are refused because their host is off, `apply_patch` by the read-only sandbox. `send_message_to_user_async` only says something in the chat      |
| If one is used anyway             | It is not there                                 | A command, a changed file, a search, another agent or server, or an event that Studio does not know ends the turn. The event comes when it has begun               |
| A switch that is gone or new      | The list is checked                             | Codex does not start if it does not know a switch. A new ability without one shows only when it is used                                                            |
| Your settings stay out            | Yes                                             | With a key, yes: Codex gets an empty home directory. With a login, your `AGENTS.md` of Codex goes along                                                            |
| Settings for the whole machine    | Not checked                                     | Those that an administrator made for Codex apply                                                                                                                   |
| Your account stays unknown        | With a key. A login tells your email address    | With a key. With a login it is **unknown**                                                                                                                         |
| Text while it is written          | Yes                                             | Each message at once, and a long edit shows when it is complete                                                                                                    |
| Usage                             | Tokens and cost                                 | Tokens                                                                                                                                                             |

- **A login** needs the directory of Codex, where the login is. `--ignore-user-config` leaves `config.toml` out, and there is no option against the `AGENTS.md` next to it. So Studio uses a login only with `NOX_STUDIO_CODEX_LOGIN=1`. It asks `codex login status` whether there is one and never reads it.
- **The tools are called directly.** Most models of Codex reach MCP tools through a script in `exec`. `features.code_mode.direct_only_tool_namespaces` offers them one by one instead, and the system prompt says so.
- **Another version of Codex** can have other tools. `NOX_STUDIO_TEST_CODEX=<program> npx vitest run apps/studio/agent/codex.test.ts` checks its requests with a pretended model and a key that is none. Codex may ask OpenAI for other things, so run it without a network, such as in a container with `--network none`. CI uses a script in place of Codex.

### Tidy

“Tidy this screen”, “Tidy this” and “Tidy the rest of this” are ordinary messages with a list. The page finds what is untidy without a model (`src/state/tidy.ts`) when it sends the message, so a request that waited or is sent again is about the present version.

- **The list** — `tidy` is `{ items, more }`. An item has its `kind`, the `layers` with their node IDs, the `property`, what the file `has`, what it could say (`to`), the design `commands` for that, and `look`: `exact`, `changes` or `unsure`, with the difference in `by`. A page sends up to 100, and `more` counts the others.
- **The rules** — [tidy.ts](tidy.ts) puts the list and what to do with it before the message, and nothing of it is in the system prompt. The agent applies what is exact, prefers the token for what is near, follows a convention of the app that the list does not know, touches nothing else, and ends with the changes in the groups “Exact” and “Changes the look”.
- **The kinds** — `token`, `property`, `default`, `class`, `wrapper`, `repeat` and `override`. `class` is a `style` that a class of the element says as well. That is also the place for a finder that suggests a class the element does not have yet: it needs the declarations that each class stands for, as `declared` of `Context` tells them for style sheets.
- **An agent elsewhere** gets the same list and rules as `context` of `studio_task`, with as many lines as fit into 60 kB. `task.begin` and `task.continue` take it from the page.

### Endpoints

The page talks to Vite under `/__nox/agent`. Only pages of this server get an answer, and no answer contains a token. Use `src/client/chat.ts` rather than these.

| Request                       | Body and result                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /status`                 | `provider`, `model`, `available`, `reason`, and `external`: `config` and `command` for another agent |
| `GET /chats`                  | `chats`: `id`, `title`, `createdAt`, `updatedAt`, `running`, `session`                               |
| `POST /chats`                 | `{ prompt, approver }`, the ID of the page's session. Returns `chat`, `turn`, `session`, `task`.     |
| `POST /chats/:id/messages`    | The same. `task` is the open task the turn goes on with, or null.                                    |
| `DELETE /chats/:id`           | Deletes a conversation that is not running, with its pictures                                        |
| `GET /chats/:id/images/:name` | A picture of the conversation                                                                        |
| `POST /chats/:id/cancel`      | `{}`. Ends the turn. Discards its task, unless it waited for a permission.                           |
| `GET /chats/:id/events`       | Server-sent events, from the start or after `?after=` or `Last-Event-ID`                             |

A message can also have

- `mentions`: `{ kind: "layer", path, node, name }` or `{ kind: "file", path, write }`. They tell the model what is meant and grant nothing. What may change is in the task.
- `images`: up to 4 pictures as `{ data }`, PNG, JPEG, GIF or WebP in base64 of up to 3.7 MB, or as `{ name }` of one that the conversation has.
- `replaces`: the number of the last turn, which this message takes the place of. Its open task is discarded.
- `again`: true if an earlier draft was lost because somebody saved the file.
- `tidy`: what is untidy, for a request to tidy up. See below.

If `task` is null, the page has 30 seconds to begin one with `session` as the actor. The events are `turn`, `status`, `task`, `thought`, `text`, `tool`, `usage`, `error` and `done`; `ChatEvent` has their types.

- `text` and `thought` have a `delta`, at most one every 40 ms. A thought is a summary of what the model considers. The page shows it while it is new, and as a step of its own once a text or a tool follows.
- `tool` comes when a call begins, once more when its input is complete, and when it is done, always with the same `call`. `steps` says each command in words, `groups` the same with everything alike in one line (each names its `steps` by index), and `places` which layer it is about, in the version named by `revision`.
- `turn` and `done` have the time as `at`. `after` of `done` is the last event of the edit server that the turn led to. The page has to know that one before it offers to save the draft.

## What this does not control

Scopes, reviews and the permission to run code hold for what goes through the edit server. **An IDE, a shell, or an agent with its own file or shell tools writes files directly and is outside these controls.** The server notices such a save, cancels the task it collides with, and keeps the saved content. It cannot prevent it. If an agent should stay inside its scope, give it the Studio tools and no others.

The checks of an edit are not a sandbox either. See "Running code" in [PROTOCOL.md](../server/PROTOCOL.md#running-code).
