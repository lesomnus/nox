# Nox Studio 0.1.7

What came after `studio-v0.1.6`, up to `studio-v0.1.7`.

## From page to page without a new start

Studio gave most pages of an app a new document. A server in the page, such as a payday sandbox, then started again at every address, at every way into a view, and at every way back.

- **The document goes on** between the pages that the app's router leads to, and the views and components that they use, as it does in the app. The server in the page keeps running, and so do caches and other modules.
- A file that the app does not lead to still gets a new document if it, or a screen before it, leaves something behind.
- **What is around `ScreenRouter` goes on as well** when only the path changes. Put what is slow to get around it, such as who is signed in and a catalog.

**To check in your setup:** the wrapper does not start anew any more when only the path of the address changes and the setup uses `ScreenRouter`. If something around the `ScreenRouter` keeps a part of `place.path` in a `useState`, or reads it in an effect without it as a dependency, let it follow `place`. What is inside of `ScreenRouter` starts anew as before, and so does everything after another `?query`.

## Codex in the Assistant panel

- **Codex in the Assistant panel** — `NOX_STUDIO_AGENT=codex` with `OPENAI_API_KEY` lets OpenAI's Codex answer in the panel, with the same tools, drafts and review as Claude. It needs the `codex` program, which Studio does not install. A Codex login is used only with `NOX_STUDIO_CODEX_LOGIN=1`.

## Examples for Edit component

- **`componentExamples` in the setup** has example props for a component that is open by itself, by file and name, such as `"src/links.tsx#NameLink"`. They can hold React elements and callbacks, which a component loses when Studio is loaded again: an avatar then shows as an avatar, and not as a box with the name of the prop. What the selected use still has wins over them, and so does a preview state. See [Examples for Edit component](../studio.md#examples-for-edit-component).
- A default export without a name gets its `screens[…].props` in **Edit component**, which placeholders hid before.
- The examples of the setup are there from the first render after a reload.

## Known limits

- **Codex has not run with a live model yet.** Its arguments and events were checked with the real Codex 0.180.0 and a pretended model.
- **Codex still offers a few tools of its own.** They are refused, and the turn ends if one does something. [The differences from Claude](https://github.com/lesomnus/nox/blob/studio-v0.1.7/apps/studio/agent/README.md#codex) are in a table.
