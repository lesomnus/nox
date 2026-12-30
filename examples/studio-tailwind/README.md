# An app with Tailwind

An app whose screens are HTML with classes of Tailwind 4 and a theme of its own in `src/app.css`. The test in `apps/studio/tests/external-tailwind.spec.ts` installs Nox and Studio from their packages into a copy of it and edits the classes, with the CSS that Tailwind really writes. Editing classes is an experiment of Studio that `nox-studio.config.ts` switches on, and `external-tailwind-off.spec.ts` tests the app without it. [`studio-app`](../studio-app) is the same for an app with components of Nox.
