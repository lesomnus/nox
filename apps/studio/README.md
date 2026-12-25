# Nox Studio

Studio shows a running React screen on a canvas and writes what you change into the screen's TSX file.

![The Studio canvas with a selected Stack, the layer tree and its properties](docs/studio.png)

Run `npm ci` and `npm run dev:studio` at the repository root. This also builds and starts the edit server, which needs [Rust](https://rustup.rs). The first build takes a few minutes. Open the local URL printed by Vite (normally http://127.0.0.1:6010). The example edits **apps/studio/fixtures/profile.tsx on disk**. Use a clean working tree or a copy of the file when experimenting.

## Editing

Press `?` for every shortcut.

- **Canvas** — Scroll or hold Space and drag to pan. Ctrl/Cmd+scroll zooms at the pointer. Drag the frame's right edge or pick 320, 480 or 960 to test the screen at another width.
- **Select** — Click an element, double-click to go inside it, press Esc for its parent and Tab for its next sibling. Ctrl/Cmd+click selects the innermost element. Hold Alt and hover to measure distances.
- **Change** — Drag the selection's handles, the hatched gap and padding regions, or a property label. Arrow keys change a number by 1, or 10 with Shift. A spacing token stays a token until you choose `px` or type a number. Nothing is written until you release or press Enter, and Esc cancels.
- **Arrange** — Drag an element on the canvas or in Layers to reorder it among its siblings. Drag from Components, or press `/`, to insert. New elements go to the end of the container.
- **Preview** — Press P or Ctrl/Cmd+E to use the app itself, and V to return. Component state may reset when a saved change reloads the screen.

One drag is one undo step. If the file changes in another editor, Studio shows the new version, clears its undo history and rejects an edit that started from the old one.

Zoom, frame width, panel sizes and the selection are kept in this browser's localStorage. They are never written to the product.

## Another screen

Set `NOX_SCREEN` to the path of a trusted TSX module inside this checkout, relative to the repository root. For example, copy the fixture and run `NOX_SCREEN=apps/studio/fixtures/copy.tsx npm run dev:studio`. Only TSX files inside the checkout are writable. Use a local development machine and keep the server on loopback. A screen runs as application code in the same page as Studio.

The screen must default-export a component runnable without props. Import editable components from `@lesomnus/nox` by name or as a namespace. The editor recognizes aliases. Keep any required providers in the screen. The inspector edits static literals and explicitly supported properties. Dynamic values, spread props and JSX inside function calls are read-only; the inspector shows the expression and its line. A component declared in the same file is read-only when it is rendered from more than one place or inside a function call, since one edit would change every instance. Nested components defined in other files are opaque. Reordering is restricted to sibling elements separated by whitespace. The editor does not track arbitrary render branches, component instances or external stylesheets. Use simple screens with one rendered instance per source element.

## Development

The editor is a dev-only Vite app. `server` holds the edit server, the only writer of the files. It maps JSX source ranges and validates a revision and a typed command before it changes the corresponding range. [PROTOCOL.md](server/PROTOCOL.md) specifies it. No editing metadata is written to the component.

`vite` holds the Vite plugin. It starts the server and stops it with Vite, forwards the browser's requests to it, and serves the draft of an open task instead of the file, so that others see it before it is saved. `src/client` is the browser's side; its [README](src/client/README.md) explains how a page uses it. `/__nox/edit` is an older endpoint on top of the same server.

- Only one edit server can run per checkout. If another Studio is open, a second one exits and says so. `NOX_STUDIO_STATE_DIR` gives the second one a separate state directory. Use it only if the two do not edit the same files.
- `NOX_STUDIO_SERVER` names a server that is already built. Cargo is not needed then.

| Directory    | Contents                                                                    |
| ------------ | --------------------------------------------------------------------------- |
| `state/`     | The store, the edit queue, layer tree helpers, persistence and engine flags |
| `canvas/`    | View, hit testing, overlays and the drag gestures                           |
| `inspector/` | Property sections and fields, generated from `tooling/catalog`              |
| `layers/`    | The layer tree                                                              |
| `palette/`   | The Components panel and quick insert                                       |
| `code/`      | The read-only source panel                                                  |
| `panels/`    | The panel registry and the resizable areas                                  |
| `toolbar/`   | Toolbar, shortcuts, help and status bar                                     |
| `source/`    | The first TSX edit engine; records expected results                         |

Overlays live in a separate layer above the screen. While designing, the screen is `inert` and hit testing uses element bounds, so Studio never adds elements between the screen's own.

`state/engine.ts` lists commands the engine does not accept yet and which of them the UI already uses. Set a flag to `true` once the server supports that command.

### The edit engine

`src/source` is the first implementation of the engine in TypeScript. Studio does not run it any more. It records the expected results below.

`fixtures/engine/cases.json` holds the expected result of every kind of edit and is shared with the Rust engine. After an intended change in behavior, run `UPDATE_ENGINE_CASES=1 npx vitest run corpus` and review the diff.

`server/crates/engine` is the same engine in Rust, parsed with Oxc. It reads `tooling/catalog/catalog.json`. After changing the catalog, run `node tooling/catalog/export.ts`. A test fails while the file is out of date. Run `cargo test` in `server` to compare the engine with the recorded cases.

### Add a panel

```tsx
import { registerPanel } from "./panels/registry";

registerPanel({
  id: "chat",
  title: "AI chat",
  slot: "aside", // or "left", "right", "bottom"
  component: Chat,
});
```

Register before the app renders, for example in `panels/builtin.tsx`. `aside` is a column right of the properties and gets a toolbar button. `bottom` panels open from the status bar. Read state with `useStudio` from `state/store.ts` and change properties with `setProps`, which shares the edit queue and undo history.

### Tests

Run `npm run check`, `npm test`, and `npm run test:studio` (Playwright Chromium). They build the edit server first; `NOX_SKIP_STUDIO_SERVER=1 npm test` leaves out the tests that need it. The browser tests edit temporary copies. Set `NOX_CHROMIUM` for a local Chromium executable. Each browser test compares the exact file text.

## AI agents

An AI agent can edit the open screen in the same tasks as the UI: from a chat in Studio, or as an MCP client you already use. It works on a draft inside a scope you choose, its code runs only after you allow it, and one undo takes back a whole request. See [agent/README.md](agent/README.md).
