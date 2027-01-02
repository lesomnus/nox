# Nox Studio

Edits the TSX screens of an app that uses `@lesomnus/nox`. Studio runs next to the app as a dev tool. It writes to the files of the app and adds nothing to its code or its build.

## Set it up

Nox and Studio are not on npm yet. Take both archives of a [release](https://github.com/lesomnus/nox/releases):

```sh
VERSION=studio-v0.1.5
npm install https://github.com/lesomnus/nox/releases/download/$VERSION/nox.tgz
npm install --save-dev https://github.com/lesomnus/nox/releases/download/$VERSION/nox-studio.tgz
npx nox-studio
```

**[Use Studio in your app](docs/studio.md)** is the guide: screens and addresses, the setup file, data from a sandbox or a real server, how a designer works, and troubleshooting. This page has the details of the options.

- Use the Studio of the same version as Nox where you can. With another version, Studio offers what the catalog of the app's Nox lists (`@lesomnus/nox/catalog.json`), or leaves out what an older one lacks. It says so in the terminal and in Issues. It starts with every Nox that has the components Studio itself is made of, and otherwise names what is missing.
- The app needs Vite 7 or later, `@vitejs/plugin-react` and React 19.
- The archive has an edit server for Linux and macOS, on x64 and arm64. On another computer the first start compiles it, which needs [Rust](https://rustup.rs) and can take several minutes. `NOX_STUDIO_SERVER` names a server that is already built.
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

| Option                 | Meaning                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `root`                 | Only files below it can be opened. Default: the directory of the configuration                                                            |
| `screens`              | Patterns for the menu of screens. Default: every TSX file                                                                                 |
| `screen`               | The screen to start with. Default: the first file that exports a component. `npx nox-studio <file>` does the same                         |
| `setup`                | The module described below                                                                                                                |
| `vite`                 | Another Vite configuration, as a path or an object. `false` for none                                                                      |
| `port`                 | Default: 6010, or the next free port. Also `--port`                                                                                       |
| `stateDir`             | Default: `.nox-studio` in `root`                                                                                                          |
| `frameNetwork`         | Where the code of the screens may go: `same-origin` (default), `listed` or `open`. Also `NOX_STUDIO_FRAME_NETWORK`                        |
| `frameHosts`           | The hosts for `listed`, such as `api.example.com`. Also `NOX_STUDIO_FRAME_HOSTS`, with commas                                             |
| `crossOriginIsolation` | For `SharedArrayBuffer`: `true`, `"require-corp"`, `"credentialless"` or `false`. Default: what the headers of the Vite configuration say |
| `tailwind`             | Experimental: `true` writes classes of Tailwind 4 instead of styles. [See below](#tailwind). Also `NOX_STUDIO_TAILWIND=1`                 |
| `components`           | What to say about components of the app. See below                                                                                        |

Screens reach only the server of Studio, with its proxies, unless you allow more. Studio asks when a screen tries to reach another host, such as an API on another port, and writes the hosts that you allow to `frameHosts`. **Network** in the bottom bar changes the mode. `frameNetwork: "open"` lets the screens go anywhere. Both edit the configuration if its options are written out in a plain object, and show the lines to paste if not.

The setup module runs in the browser, together with the screen. It gives screens what the app has around them: global styles, a session, a router, a theme and data. Studio adds the styles and the theme of Nox if a file of the app imports `@lesomnus/nox`, and nothing otherwise.

If there is no setup, Studio reads the module that `index.html` runs, such as `src/main.tsx`. When that imports a style sheet or wraps the app in a component that the screen does not get, Studio says so and offers to write the setup. It copies imports of style sheets, and only lists the components.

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

### Screens that need something

A screen that throws because the app passes it something can be fixed in two ways:

- **In Studio** — **Preview states…** in the error, or in the inspector while nothing is selected, takes JSON for any number of named situations, such as _Empty_, _Loading_ and _Error_. The dialog lists the properties with their types. The menu in the toolbar switches between the states, and **Compare states** shows them side by side. They are kept in `preview-states.json` in the state directory, for this machine only. Their values win over those of the setup, and over what `render` passes to `Screen`.
- **In the setup module** — For everybody who works on the app, and for values that JSON does not have.

Replace providers that load data with ones that hold an example. A session, a router and a query cache look like this:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ScreenRouter } from "@lesomnus/nox-studio/react-router";

const queries = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
queries.setQueryData(["orders"], [{ id: 1, name: "Paper" }]);

export default defineSetup({
  wrapper: ({ children, place }) => (
    <QueryClientProvider client={queries}>
      <ScreenRouter place={place}>
        <SessionProvider session={{ user: "Ada", call: async () => {} }}>
          {children}
        </SessionProvider>
      </ScreenRouter>
    </QueryClientProvider>
  ),
});
```

Use `render` in place of `props` for properties that need hooks. **Preview** runs the app's event code, so use example data or a dev server, and not a real account.

## The app's own components

Studio reads the types of every component that a screen imports, with the TypeScript of the app, or with its own if that is version 7, which other programs cannot use yet. They are in Components under **This project** and have an inspector: strings, numbers, booleans and unions of strings become fields, and `children` decides whether something can be put inside. Studio makes up what is required, such as `title="Title"` or `onClose={() => {}}`. If it cannot, the component says what is missing. In a large app that takes some seconds, during which Studio is ready for everything else. The answer is kept in the state directory for the next start. While Studio runs, it follows the source files, `tsconfig.json` and the lock file: a component or a property that you add is there a moment after you save.

`components` in the configuration adds what types do not tell, and components that no screen imports yet:

```ts
export default defineConfig({
  components: {
    "src/ui/card.tsx#Card": {
      label: "Card",
      group: "Cards",
      props: { title: "New card" },
      parents: ["Stack", "Grid", "main"],
      hidden: ["testId"],
      presets: [{ label: "Loud card", props: { title: "Look", tone: "loud" } }],
    },
    // The default export of a module.
    "src/ui/tag.tsx": { children: "text" },
    "@acme/ui#Badge": { insert: false },
  },
});
```

| Entry      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `label`    | Its name in Components                                                                        |
| `group`    | Its section there. Default: This project                                                      |
| `props`    | Properties of a new one                                                                       |
| `children` | What can be put inside: `any`, `text` or `none`. Default: what the type of `children` says    |
| `parents`  | The only layers it can be put into, by name                                                   |
| `hidden`   | Properties that the inspector leaves out                                                      |
| `insert`   | `false` leaves it out of Components                                                           |
| `presets`  | More entries, with a `label` and `props`, `content` or `jsx` with `<{tag}>` for the component |

Properties for elements, such as `icon` or `header` with the type `ReactNode`, are rows in Layers, below the component. Insert or drag an element into one.

## Tailwind

In an app with Tailwind, Studio writes styles, as in any other app. The classes of an element are a list that you can change, the fields show what they give the element, and a new value goes to `style`, a property of the component or the rule in a style sheet that it comes from. A class that you add to the list has its CSS once the file is saved. Issues tells you about the setting below until you dismiss it.

### Write classes (experimental)

```ts
export default defineConfig({ tailwind: true });
```

`NOX_STUDIO_TAILWIND=1` switches it on for one start, and `0` off. This is an experiment, and it can change or go away.

It needs Tailwind 4. **Tailwind 3 is not supported.** With the setting, Studio says so in the terminal and in Issues, and goes on as without it.

With the setting, the inspector and the handles on the canvas read and write classes on HTML elements: layout, spacing, size, color and typography. Dragging the padding of `p-4` makes it `p-6`, and a value that the theme has no name for becomes `p-[13px]`. The theme comes from `@theme` in the style sheets of the project. Studio does not read a configuration that a style sheet names with `@config`, or what a `@plugin` adds. Classes with those names work, and Studio leaves them alone.

- What an element has in `style` stays there. An element with a `style` and no class gets further styles there as well.
- Classes with a variant, such as `md:p-4` or `hover:underline`, are chips that Studio leaves alone. They can still win over what the inspector says.
- `gap-x-2` and `gap-y-2` are **columnGap** and **rowGap** in the inspector. A gap that you drag on the canvas changes the one of its direction if the element has it, and `gap-2` otherwise.
- A class list that code puts together is locked as a whole.
- Tailwind writes the CSS of a class when a file has it. Until it arrives, Studio draws what the class stands for. If it has not come after 15 seconds, the page shows the element without it, for example because Tailwind does not read that file.
- Tailwind looks for classes below the root of the app's Vite configuration, as it does in the app itself.

## Ask an AI agent

The assistant needs one more package in the app and an API key. `npx nox-studio` then has the same assistant as in the repository of Nox:

```sh
npm install --save-dev @anthropic-ai/claude-agent-sdk
ANTHROPIC_API_KEY=… npx nox-studio
```

Or use OpenAI's Codex, which is a program of its own and no package of the app:

```sh
npm install --global @openai/codex
NOX_STUDIO_AGENT=codex OPENAI_API_KEY=… npx nox-studio
```

Studio has not been tried with the service of OpenAI yet. What is different from Claude is in `apps/studio/agent/README.md` of the package.

An agent that you already use can connect instead. `npx nox-studio mcp --config` prints the entry for its configuration, and needs no key. If you start Studio with `--config <file>`, add `--project-config <file>`.

## Limits

- Studio shows one component of a file: the one in `export`, or else the default export, the one named like the file, or the first one.
- Objects and arrays can be edited while they are literals. A union of objects can too, if a member with a constant in each, such as `kind`, tells them apart. Choosing another one keeps what both need and writes the rest anew. A function is shown as **Handled in code**, with a way to its line.
- Of the style sheets, Studio reads CSS Modules (`*.module.css`), plain CSS that the screen or the setup imports, and the theme of Tailwind if you switched that on. Rules for a state, a media query, a `@layer` or several classes are only shown. A class of plain CSS has to be a text in `className`. Sass and Less are not read, and their classes are text.
- New code follows the Prettier configuration of the project, or `.editorconfig`. `overrides` and configurations that are not JSON, such as `prettier.config.js`, need Prettier installed in the project. Without it, Studio says so in the terminal and in Issues, and names the file.
- Studio knows what a component of the app renders if its source always returns the same element of HTML, such as a `tr`. Then the rules of that element hold for it. Any other component can be put anywhere in a table or a list.
- A value that code decides is locked and names its line.
- Lists of `screens` are read again when the menu is loaded, but new dependencies can make the page start over once.
