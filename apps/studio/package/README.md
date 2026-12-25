# Nox Studio

Edits the TSX screens of an app that uses `@lesomnus/nox`. Studio runs next to the app as a dev tool. It writes to the files of the app and adds nothing to its code or its build.

## Set it up

Studio is not on npm yet. In a checkout of Nox, run `npm run build`, `npm pack` and `node scripts/pack-studio.mjs .`, and install both archives in the app:

```sh
npm install ./lesomnus-nox-0.1.0.tgz
npm install --save-dev ./lesomnus-nox-studio-0.1.0.tgz
npx nox-studio
```

- Studio and Nox have to come from the same version. Studio does not start if the app's Nox lacks a component that it offers.
- The app needs Vite 7 or later, `@vitejs/plugin-react` and React 19.
- The first start compiles the edit server, which needs [Rust](https://rustup.rs). `NOX_STUDIO_SERVER` names a server that is already built.
- Studio keeps the journal of unfinished edits in `.nox-studio`, which git ignores by itself.

## Tell it about the app

Studio takes plugins, aliases, styles, variables and proxies from the `vite.config.*` of the app. The rest is in an optional `nox-studio.config.ts` next to it:

```ts
import { defineConfig } from "@lesomnus/nox-studio";

export default defineConfig({
  screens: "src/screens/**/*.tsx",
  setup: "studio/setup.tsx",
});
```

| Option     | Meaning                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| `root`     | Only files below it can be opened. Default: the directory of the configuration |
| `screens`  | Patterns for the menu of screens. Default: every TSX file                      |
| `screen`   | The screen to start with. `npx nox-studio <file>` does the same                |
| `setup`    | The module described below                                                     |
| `vite`     | Another Vite configuration, as a path or an object. `false` for none           |
| `port`     | Default: 6010, or the next free port. Also `--port`                            |
| `stateDir` | Default: `.nox-studio` in `root`                                               |

The setup module runs in the browser, together with the screen. It gives screens what the app has around them: global styles, a session, a router, a theme and data.

```tsx
import { defineSetup } from "@lesomnus/nox-studio";
import "../src/app.css";
import { SessionProvider } from "../src/session";

export default defineSetup({
  wrapper: ({ children }) => (
    <SessionProvider session={example}>{children}</SessionProvider>
  ),
  screens: {
    "src/screens/account.tsx": { props: { account: { id: "1" } } },
    "src/screens/orders.tsx": { export: "Orders" },
  },
});
```

Use `render` in place of `props` for properties that need hooks. **Preview** runs the app's event code, so give the setup example data and not a real account.

## Ask an AI agent

The assistant needs one more package in the app and an API key. `npx nox-studio` then has the same assistant as in the repository of Nox:

```sh
npm install --save-dev @anthropic-ai/claude-agent-sdk
ANTHROPIC_API_KEY=… npx nox-studio
```

An agent that you already use can connect instead. `npx nox-studio mcp --config` prints the entry for its configuration, and needs no key.

## Limits

- Studio shows one component of a file: the one in `export`, or else the default export, the one named like the file, or the first one.
- The app's own components are in Layers and the inspector, which changes the properties that the file sets on them. The palette offers only Nox components. HTML elements are drawn, but only the code changes them.
- A value that code decides is locked and names its line.
- Lists of `screens` are read again when the menu is loaded, but new dependencies can make the page start over once.
