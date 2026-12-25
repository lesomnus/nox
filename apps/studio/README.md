# Nox Studio

Run `npm ci` and `npm run dev:studio` at the repository root. Open the local URL printed by Vite (normally http://127.0.0.1:6010). The example edits **apps/studio/fixtures/profile.tsx on disk**. Use a clean working tree or a copy of the file when experimenting.

- In Design, select a component on the canvas or in Layers. Change Gap, then press Enter or move focus to save. Escape cancels a numeric preview. Drag the right handle to resize.
- Use Add on a supported container, drag between direct siblings in Layers, or edit literal Text and Button content. A drag is a single undo step. Use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z outside text fields.
- Change the same file in your IDE. Vite reloads the screen and inspector. External changes invalidate undo history. A pending edit based on an older version is rejected.
- Switch to Preview to exercise application callbacks. Component state may reset when the screen module is replaced.

## Another screen

Set `NOX_SCREEN` to the path of a trusted TSX module inside this checkout, relative to the repository root. For example, copy the fixture and run `NOX_SCREEN=apps/studio/fixtures/copy.tsx npm run dev:studio`. Only that file is writable through the editor. Use a local development machine and keep the server on loopback. A screen runs as application code in the same page as Studio.

The screen must default-export a component runnable without props. Import editable components from `@lesomnus/nox` by name or as a namespace. The editor recognizes aliases. Keep any required providers in the screen. The inspector edits static literals and explicitly supported properties. Dynamic values, spread props and JSX inside function calls are conservative read-only cases. A component declared in the same file is read-only when it is rendered from more than one place or inside a function call, since one edit would change every instance. Nested components defined in other files are opaque. Reordering is restricted to sibling elements separated by whitespace. The editor does not track arbitrary render branches, component instances or external stylesheets. Use simple screens with one rendered instance per source element.

## Development

The editor is a dev-only Vite app. The server maps JSX source ranges and adds selection attributes to the preview. It validates a revision and a typed command before changing the corresponding source range. No editing metadata is written to the component. The inspector uses the catalog in `tooling/catalog`. The root package ships the runtime primitives independently.

`fixtures/engine/cases.json` holds the expected result of every kind of edit and is shared with the Rust engine. After an intended change in behavior, run `UPDATE_ENGINE_CASES=1 npx vitest run corpus` and review the diff.

`server/crates/engine` is the same engine in Rust, parsed with Oxc. It reads `tooling/catalog/catalog.json`. After changing the catalog, run `node tooling/catalog/export.ts`. A test fails while the file is out of date. Run `cargo test` in `server` to compare the engine with the recorded cases.

Run `npm run check`, `npm test`, and `npm run test:studio` (Playwright Chromium). The browser test edits a temporary copy. Set `NOX_CHROMIUM` for a local Chromium executable.
