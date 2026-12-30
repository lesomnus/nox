# An app that uses Nox and Studio

An ordinary app with its own `package.json`, components, session and code style. The test in `apps/studio/tests/external.spec.ts` installs Nox and Studio from their packages into a copy of it and edits its screens.

| File                                 | Shows                                                              |
| ------------------------------------ | ------------------------------------------------------------------ |
| `src/screens/welcome.tsx`            | Plain HTML and components of the app, without Nox or Tailwind      |
| `src/screens/invoice.tsx`            | A screen that needs props, which **Preview props** in Studio takes |
| `src/components/`                    | Components of the app, which Studio reads from their types         |
| `nox-studio.config.ts`, `components` | Labels, properties and presets that the types do not tell          |

[`studio-tailwind`](../studio-tailwind) is an app with Tailwind.

Nothing here imports Studio except `nox-studio.config.ts` and `studio/setup.tsx`, which `npm run build` does not include.
