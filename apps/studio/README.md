# Nox Studio

Studio shows a running React screen on a canvas and writes what you change into the screen's TSX file.

![The Studio canvas with a selected Stack, the layer tree and its properties](docs/studio.png)

Run `npm ci` and `npm run dev:studio` at the repository root. This also builds and starts the edit server, which needs [Rust](https://rustup.rs). The first build takes a few minutes. Open the local URL printed by Vite (normally http://127.0.0.1:6010). The example edits **apps/studio/fixtures/profile.tsx on disk**. Use a clean working tree or a copy of the file when experimenting.

## Editing

Press `?` for every shortcut.

- **Canvas** — Scroll or hold Space and drag to pan. Ctrl/Cmd+scroll zooms at the pointer. Drag the frame's right edge or pick 320, 480 or 960 to test the screen at another width.
- **Select** — Click an element, double-click to go inside it, press Esc for its parent and Tab for its next sibling. Ctrl/Cmd+click selects the innermost element. Hold Alt and hover to measure distances.
- **Change** — Drag the selection's handles, the hatched gap and padding regions, or a property label. Arrow keys change a number by 1, or 10 with Shift. A token stays a token until you choose `px` or type a number, and a field also takes a token name or a CSS value such as `50%`. The running app follows a drag, but nothing is written until you release or press Enter, and Esc cancels. Clear a field, or use the `×` next to its label, to remove the property.
- **Size** — Each axis is Fixed, Hug or Fill. Colors come from the theme or the picker. Less common properties are under **More**. Responsive `below` rules are summarized and link to their line.
- **Arrange** — Drag an element on the canvas or in Layers to reorder it or to move it into another container. In Layers, the middle of a row means inside and its edges mean next to it. Drag from Components, or press `/`, to insert next to the selection. Shift+A wraps the selection in a Stack, Ctrl/Cmd+D duplicates it and Delete removes it. A container that cannot hold a component says why.
- **Check** — Issues in the status bar counts missing labels and alternative text, unconnected handlers, nesting problems and unused imports. Deleting the last use of a component leaves its import, which appears here.
- **Use the app** — Hold Alt over the canvas to click and type in the app without leaving Design. Press P or Ctrl/Cmd+E for Preview, which hides the editor, and V to return. The app keeps its state while you edit, as with React Fast Refresh. It starts over if the file exports something besides components, or if the hooks of a component change.
- **Problems** — If the file has a syntax error or the screen throws, the canvas keeps the last version that worked. The errors are listed with their lines, and a click opens the line in the Code panel.

One drag is one undo step. If the file changes in another editor, Studio shows the new version, ends a drag and rejects an edit that started from the old one.

Zoom, frame width, panel sizes and the selection are kept in this browser's localStorage. They are never written to the product.

## Another screen

The menu next to the Studio name switches between the screens in `fixtures/`. **Open file…** in it, or Ctrl/Cmd+O, opens any TSX file of this checkout by its path from the repository root, and lists recent files. Every open Studio page switches to it. Zoom and selection are kept per file. `NOX_SCREEN=apps/studio/copy.tsx npm run dev:studio` starts with that file.

The edit server refuses paths outside the checkout and files that are not TSX. Open only files you trust. Use a local development machine and keep the server on loopback. A screen runs as application code in the same page as Studio.

The screen must default-export a component runnable without props. Import editable components from `@lesomnus/nox` by name or as a namespace. The editor recognizes aliases. Keep any required providers in the screen. The inspector edits static literals and explicitly supported properties. Dynamic values, spread props and JSX inside function calls are read-only; the inspector shows the expression and its line. A component declared in the same file, and one from another module, is a layer with the props its instance has. Elements inside a component that is rendered from more than one place, or inside a loop, are read-only by default, since one edit changes every instance. An element that code places, such as one inside a condition or a list, cannot be moved, duplicated or deleted. The editor does not track arbitrary render branches, component instances or external stylesheets. Use simple screens with one rendered instance per source element.

## Development

The editor is a dev-only Vite app. `server` holds the edit server, the only writer of the files. It maps JSX source ranges and validates a revision and a typed command before it changes the corresponding range. [PROTOCOL.md](server/PROTOCOL.md) specifies it. No editing metadata is written to the component.

`vite` holds the Vite plugin. It starts the server and stops it with Vite, forwards the browser's requests to it, and serves the draft of an open task instead of the file, so that others see it before it is saved. `src/client` is the browser's side; its [README](src/client/README.md) explains how a page uses it.

- Only one edit server can run per checkout. If another Studio is open, a second one exits and says so. `NOX_STUDIO_STATE_DIR` gives the second one a separate state directory. Use it only if the two do not edit the same files.
- `NOX_STUDIO_SERVER` names a server that is already built. Cargo is not needed then.

| Directory    | Contents                                                             |
| ------------ | -------------------------------------------------------------------- |
| `state/`     | The store, layer tree helpers, nesting and issue checks, persistence |
| `canvas/`    | View, hit testing, overlays and the drag gestures                    |
| `inspector/` | Property sections and fields, generated from `tooling/catalog`       |
| `layers/`    | The layer tree                                                       |
| `palette/`   | The Components panel and quick insert                                |
| `code/`      | The read-only source panel                                           |
| `panels/`    | The panel registry and the resizable areas                           |
| `toolbar/`   | Toolbar, shortcuts, help and status bar                              |
| `source/`    | The TypeScript edit engine, the reference for tests                  |

Overlays live in a separate layer above the screen. While designing, the screen is `inert` and hit testing uses element bounds, so Studio never adds elements between the screen's own.

Every edit is one command from `tooling/catalog`. The response tells where each layer went, so the selection can follow it. Several commands made together are one step, which is written completely or not at all. A drag sends its positions to a draft that every page previews, and saves once.

### The edit engine

`fixtures/engine/cases.json` holds the expected result of every kind of edit and is shared with the Rust engine. After an intended change in behavior, run `UPDATE_ENGINE_CASES=1 npx vitest run corpus` and review the diff.

The engine changes as little source as it can, by these rules:

- **Text** — `content` is the text as React renders it, with collapsed white space and decoded entities. A write keeps the indentation and every line and entity the change does not touch. Text that was wrapped wraps again at the width the file seems to use: its longest line, between 80 and 100 columns.
- **Code between text** — `content` is then locked with its source, and the literal parts are `content.0`, `content.2` and so on.
- **New properties** — They follow the last property that comes before them in the order of the catalog. A tag with a property per line gets a new line. A tag on one line stays on it, even if it becomes too long. `true` is written as `wrap`, not `wrap={true}`.
- **CSS strings** — They are checked against the type of the property. `invalid_css` says what is allowed.
- **Structured values** — `below` and tracks have `parts`, which `path` addresses: `{ "type": "set", "id": "n0", "name": "below", "path": [0, "columns"], "value": 2 }`. `list` inserts or removes a rule or a track.
- **Shared elements** — A locked field with `unlock` accepts a command that repeats the value as its `scope`: `template` changes every item of a loop, `definition` every instance of a component.
- **Copies** — Static IDs in a duplicate get a new number, together with the references to them in the copy.

IDs are `n0`, `n1` and so on for catalog components, and `x0`, `x1` for local components, other modules and fragments. The model on the wire leaves out what the catalog already says; `expand` in `tooling/catalog` joins the two.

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

Register before the app renders, for example in `panels/builtin.tsx`. `aside` is a column right of the properties and gets a toolbar button. `bottom` panels open from the status bar. Read state with `useStudio` from `state/store.ts` and change properties with `setProps`, which shares the undo history.

### Tests

Run `npm run check`, `npm test`, and `npm run test:studio` (Playwright Chromium). Each browser test edits a temporary copy on its own port and compares the exact file text. Set `NOX_CHROMIUM` for a local Chromium executable.

The tests build the edit server first; `NOX_SKIP_STUDIO_SERVER=1 npm test` leaves out the tests that need it.

## AI agents

An AI agent can edit the open screen in the same tasks as the UI: from a chat in Studio, or as an MCP client you already use. It works on a draft inside a scope you choose, its code runs only after you allow it, and one undo takes back a whole request. See [agent/README.md](agent/README.md).
