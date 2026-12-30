# Nox Studio 0.1.0

The first pilot of Nox Studio, an editor for screens that are built with `@lesomnus/nox`. It runs a React screen on a canvas and writes every change into its TSX file. Designers and developers work on the same file, and the app needs nothing from Studio to build or run.

The [guide](https://github.com/lesomnus/nox/blob/studio-v0.1.0/apps/studio/docs/guide.md) explains how to use it.

## What it does

- **Direct editing** — Select, resize, space, align, reorder and type on the running screen, or use the properties. A drag is one step to undo. Only the changed part of the file is rewritten, and new code is laid out as Prettier prints it.
- **Layout primitives** — Stack, Grid, Box, Text, Layer and others from Nox, with Hug, Fill and Fixed sizes, theme tokens and rules for narrow containers.
- **New screens** — A file from a blank, form, list or dashboard template, or a first component in a screen that returns nothing.
- **Behavior without code** — A state for a Switch or a Dialog, and what a Button opens, toggles or leads to. The code is shown before it is written.
- **Several widths** — The screen at 320, 480 and 960 px side by side, each of which can be edited.
- **Other elements** — Plain HTML with its structure (tags, tables, SVG parts), and the app's own components with the properties, slots, objects and lists that their types name.
- **Tailwind 4, as an experiment** — Studio writes styles, also in an app with Tailwind. With `tailwind: true` in `nox-studio.config.ts` or `NOX_STUDIO_TAILWIND=1`, it reads and writes classes instead. It is off by default and can change.
- **Preview states** — Named sets of properties for a screen that needs them, side by side if you like.
- **Preview** — The screen runs in an origin of its own, away from the editor. Click and type in it as in the app.
- **Assistant** — A request in your own words changes a draft inside a scope that you set. Nothing is saved before you agree, and one Undo takes all of it back. An agent that you already use can connect over MCP.
- **History and several windows** — Every saved change with its code, and marks for what others have selected. One window or agent changes a file at a time. If a file is saved in another editor, Studio shows the new version.

## Run it

In a checkout of Nox, with Node 22.12 or later and [Rust](https://rustup.rs):

```sh
npm ci
npm run dev:studio
```

Open the address that it prints, normally <http://127.0.0.1:6010>. The first start compiles the edit server.

To use Studio in another app, build both archives and install them there. The app needs React 19, Vite 7 or later and `@vitejs/plugin-react`. See [Set it up](https://github.com/lesomnus/nox/blob/studio-v0.1.0/apps/studio/package/README.md#set-it-up).

```sh
npm run build && npm pack && node scripts/pack-studio.mjs .
```

## Known limits

- **The assistant has not run with a live model yet.** Its tests use a scripted agent and check the requests of the real SDK without sending them to a model.
- **Code that you approve runs without a sandbox against the network.** It is kept away from the editor, the edit server and your keys. It can use the network and read the source files of the project. Before you approve, Studio says which computers new code talks to and asks for a tick for each new one. That is advice from reading the code, and code can hide what it does. To enforce a limit, set `NOX_STUDIO_FRAME_NETWORK` to `listed` or `same-origin`, which closes the network of the screen in the browser. Run only code and screens that you trust, and keep Studio on your own machine.
- **Use a browser based on Chromium.** All tests run there. The basics also pass in Firefox and in WebKit, the engine of Safari.
- **Rust is needed**, because the edit server is not distributed as a program. `NOX_STUDIO_SERVER` names one that is already built.
- **Not on npm.** Neither package is published.
- **The repository is large to install.** The Claude Agent SDK is a development dependency with a program of about 335 MB (Linux, arm64). An app only needs it for the assistant.
- **Undo ends with the edit server.** The history is lost when Studio restarts. Use Git for older versions.
- **Not everything can be edited.** Values that code decides are locked, functions as properties are only shown, and style sheets are not read.
- **Tailwind 3 is not supported.** Studio edits such an app like one without Tailwind, and says so if the setting is on.
- **Of the Prettier settings of an app**, `objectWrap`, `quoteProps` and `arrowParens` are not followed for new code.

The layout primitives are provisional until the first tagged release of Nox. See the [component contract](https://github.com/lesomnus/nox/blob/studio-v0.1.0/docs/contract.md).
