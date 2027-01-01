# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Codex in the Assistant panel** — `NOX_STUDIO_AGENT=codex` with `OPENAI_API_KEY` lets OpenAI's Codex answer in the panel, with the same tools, drafts and review as Claude. It needs the `codex` program, which Studio does not install. A Codex login is used only with `NOX_STUDIO_CODEX_LOGIN=1`.

## Examples for Edit component

- **`componentExamples` in the setup** has example props for a component that is open by itself, by file and name, such as `"src/links.tsx#NameLink"`. They can hold React elements and callbacks, which a component loses when Studio is loaded again: an avatar then shows as an avatar, and not as a box with the name of the prop. What the selected use still has wins over them, and so does a preview state. See [Examples for Edit component](../studio.md#examples-for-edit-component).
- A default export without a name gets its `screens[…].props` in **Edit component**, which placeholders hid before.
- The examples of the setup are there from the first render after a reload.

## Known limits

- **Codex has not run with a live model yet.** Its arguments and events were checked with the real Codex 0.180.0 and a pretended model.
- **Codex still offers a few tools of its own.** They are refused, and the turn ends if one does something. [The differences from Claude](https://github.com/lesomnus/nox/blob/main/apps/studio/agent/README.md#codex) are in a table.
