# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Codex in the Assistant panel** — `NOX_STUDIO_AGENT=codex` with `OPENAI_API_KEY` lets OpenAI's Codex answer in the panel, with the same tools, drafts and review as Claude. It needs the `codex` program, which Studio does not install. A Codex login is used only with `NOX_STUDIO_CODEX_LOGIN=1`.

## Known limits

- **Codex has not run with a live model yet.** Its arguments and events were checked with the real Codex 0.180.0 and a pretended model.
- **Codex still offers a few tools of its own.** They are refused, and the turn ends if one does something. [The differences from Claude](https://github.com/lesomnus/nox/blob/main/apps/studio/agent/README.md#codex) are in a table.
