# An app that uses Nox and Studio

An ordinary app with its own `package.json`, components, session and code style. The test in `apps/studio/tests/external.spec.ts` installs Nox and Studio from their packages into a copy of it and edits its screens.

Nothing here imports Studio except `nox-studio.config.ts` and `studio/setup.tsx`, which `npm run build` does not include.
