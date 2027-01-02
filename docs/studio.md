# Use Studio in your app

Nox Studio shows the screens of your app on a canvas. A designer changes them there, and Studio writes the changes to the TSX files. It is a dev tool: nothing of it gets into the code or the build of the app.

- [Install and start](#install-and-start)
- [Screens](#screens)
- [The setup file](#the-setup-file): providers, router, session
- [Data in screens](#data-in-screens): a sandbox in the page, the real server, and other situations
- [How a designer works](#how-a-designer-works)
- [What Studio writes](#what-studio-writes)
- [Configuration](#configuration)
- [Coding agents](#coding-agents)
- [Troubleshooting](#troubleshooting)

## Install and start

The app needs Vite 7 or later, `@vitejs/plugin-react`, React 19 and Node 22.12 or later. It does not have to use Nox in its code, but the package has to be installed.

Nox and Studio are not on npm yet. A release on GitHub has both as archives. Choose one from the [list of releases](https://github.com/lesomnus/nox/releases) and take both files from it:

```sh
VERSION=studio-v0.1.5
npm install https://github.com/lesomnus/nox/releases/download/$VERSION/nox.tgz
npm install --save-dev https://github.com/lesomnus/nox/releases/download/$VERSION/nox-studio.tgz
npx nox-studio
```

Run this in the directory with the `package.json` and the `vite.config.*` of the app. Open the address that the terminal shows, which is `http://127.0.0.1:6010` or the next free port. Studio needs no configuration to start. It takes plugins, aliases, styles, variables and proxies from the Vite configuration.

The archive has a built edit server for Linux and macOS, on x64 and arm64. On another computer the first start compiles it with [Rust](https://rustup.rs), which can take several minutes.

`npm run studio` is easier to remember. Add `"studio": "nox-studio"` to the `scripts` of the app.

To try Studio without a change of `package.json`, install its archive with `npm install --no-save`. The next `npm install` takes it away again. [Check its types](#check-its-types) says what `tsc` needs then.

## Screens

A **screen** is a component in a TSX file that Studio shows on the canvas. There are two kinds, and both open the same way:

- **A page of the app.** Studio reads the router. `/assets/:id` with `<AssetPage />` opens `asset.tsx` with that component, at an address of that route.
- **Any other file with a component**, such as a view that only gets properties, or a draft that no route has yet.

You do not have to move files. Name the ones that a designer works on in `nox-studio.config.ts`, next to `package.json`:

```ts
import { defineConfig } from "@lesomnus/nox-studio";

export default defineConfig({
  screens: ["src/pages/**/*.tsx", "src/app/*.view.tsx"],
  setup: "studio/setup.tsx",
});
```

### A page and its view

A page is easier to work on in two files: `assets.tsx` reads the data and passes it on, and `assets.view.tsx` draws it from properties. The page then has only a few layers, and the view has the rest. This is a suggestion. Studio shows pages that do both as well.

1. Open the page, with its data.
2. Choose **Edit AssetsView** in Properties, or double-click the page. Studio finds the view by its file name, `*.view.tsx`, also if other components of the page are around it. Studio opens the view with the properties that the page gives it **at this moment**, so you design with the real data.
3. Change what you like. It is written to `assets.view.tsx`. **Esc** or the name of the page above the canvas goes back.

The view keeps the properties that it was opened with. It does not follow the page any more, so what a button changes there does not show. The functions are still those of the page: in Preview, a button that deletes something **does call the server**. Go back to the page to try what the buttons do.

**A page with tabs** often has a view for its frame and one for each tab. Properties then has a button for each view that the page shows now, such as **Edit ReservationsView** and **Edit CalendarView**, and a double-click opens the innermost view below the pointer. While one of them is open, Properties has a button for the others. To get to another tab, choose it in Preview first, or open the page at the address of the tab.

A view, and any other component of a page, keeps the address of its page. The `wrapper` of the setup gets the same `place` for it, so that what the page has around it is there too: the session, a catalog, a client for the server.

A view that you open from the list of files gets the properties of the page if that page is on the canvas. Otherwise it gets the examples in the setup. Without any, Studio says that it **needs example properties** and names them. You can then:

- Choose **Show it in assets**, and open the view from there.
- Choose **Give examples…**. Studio fills in a value for every property by its type. Change them, and they are used on this machine. **Copy for the setup** copies them for `screens` in [the setup file](#the-setup-file), for everybody.

Functions need no example. Studio passes some that do nothing.

### Tables and lists from data

A view can consist mostly of a table whose rows come from data. This is what there is to design:

- **Can be changed on the canvas:** the words in the headings, the width and the alignment of a column, the title above the table, the text of an empty list, and the components in a cell, such as the tone of a Badge that has a fixed one. A row is written once, so a change of one cell changes that column in every row.
- **Has a lock:** everything that the data says, such as `{row.name}`. Change the data, or the examples in the setup.

**Choose the width first.** Many views draw a table when there is room and a list on a phone. At a width of 480 the canvas then shows a list with nothing but data, and the headings are in Layers but not on the canvas. Choose 960 to work on the table. Both are in the same file.

### Addresses

While nothing is selected, Properties has **Address**. It is what the address bar of a browser would show, and the router and the page see it.

- **Open file** (`Ctrl/Cmd+O`) lists the routes. Type an address such as `/assets/a-1` to open that page there.
- A route with parameters opens with `1` for each, as in `/assets/1`. Put an identifier that exists in its place, or give one for everybody in the setup, as [below](#the-setup-file).
- **With the app around it** shows the page inside of the navigation of the app, if the setup has a `shell`. The layers stay those of the page.
- When the app goes to another page in Preview, the screen stays and Studio offers to open that page.

### Which routers

Studio finds the routes in the code of React Router 6 and 7, TanStack Router and wouter: `<Route path element>` and `<Route path Component>`, also nested and without a path, and route objects with `children`. An address that the code computes is not found.

`ScreenRouter`, described below, is for React Router 7. For other routers, write the wrapper yourself. The frame has the address already when it runs, so a router that reads `location` works.

| React Router 7                                                                 | On the canvas                                                                            |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `useParams`, `useNavigate`, `useLocation`, `Link`                              | Work                                                                                     |
| Loaders and actions of route objects                                           | Work if `ScreenRouter` gets `routes`. Those of the layouts run too                       |
| `lazy` of a route object                                                       | Its loader works. The component comes from the file on the canvas                        |
| Guards and layouts without properties, such as `<Route element={<KnownId />}>` | Are around the page as in the app, also if the file of the router does not export them   |
| A layout with properties, such as `<Shell session={session}>`                  | Studio cannot know the properties. Put it into `shell` of the setup, or into the wrapper |
| `errorElement`                                                                 | Not tested. A screen that throws is listed in Issues                                     |
| Framework mode (`routes.ts`, `+types`, rendering on a server)                  | Not supported                                                                            |

## The setup file

Pages expect something around them: a session, a router, a theme, a client for the server. The app has that in `main.tsx`, which Studio does not run. The setup file says it for the canvas. The names from `../src` are those of your app:

```tsx
// studio/setup.tsx
import { defineSetup } from "@lesomnus/nox-studio";
import { ScreenRouter } from "@lesomnus/nox-studio/react-router";
import { Providers } from "../src/app/providers";
import { Shell } from "../src/app/shell";
import { SessionProvider } from "../src/session";
import "../src/app.css";

export default defineSetup({
  wrapper: ({ children, place }) => (
    <Providers>
      <ScreenRouter place={place}>
        <SessionProvider>{children}</SessionProvider>
      </ScreenRouter>
    </Providers>
  ),
  shell: ({ children }) => <Shell>{children}</Shell>,
  screens: {
    "src/pages/asset.tsx": { address: "/assets/a-1" },
    "src/pages/asset.view.tsx": { props: { name: "Laptop", tags: [] } },
  },
});
```

It runs in the browser, in the same page as the screen, through the Vite configuration of the app. Everything that the app can import, it can import.

- **`wrapper`** is around every screen, also around a component that is open alone. It must not need a route.
- **`place`** is `{ path, route, params, shell }`: the address, the route that the app has for it, its parameters, and whether somebody wants to see the app around the page. `route` is missing for a file without one.
- **At another address**, everything inside of `ScreenRouter` starts anew, and what is around it goes on with another `place`, as in the app. Put what is slow to get around it if it needs no router: who is signed in, a catalog. Do not keep what you read from `place.path` in a `useState` there. After another `?query`, after the switch for the app around the page, and in a setup without `ScreenRouter`, the whole wrapper starts anew.
- **The document goes on too** between the pages of the app and the views and components that they use. A server in the page, a cache and other modules keep what they have. A screen that the router does not lead to gets a new document if it, or a screen before it, leaves something behind.
- **`shell`** is what the app has around its pages. Studio puts it inside of the wrapper while the switch is on. With `true`, the wrapper does that itself, by `place.shell`.
- **`screens`** has an entry for each file that needs one: `props`, `address`, `export` for a file with several components, and `render` for properties that need hooks.
- **Guards and layouts of the routes** are between the shell and the page without your doing, if they need no properties and the setup uses `ScreenRouter`. What the setup imports itself, Studio leaves to it. Those with properties belong into the setup. For one that only some pages have, look at `place.route`.
- **Theme and language** are providers like the others. The styles of Nox are there without an import if the app uses Nox. Import the global style sheets of the app here.

### The start of the app

Look through `main.tsx`, and repeat in the setup what it does besides rendering: imports that only do something, such as a registry of messages, the time zone and the language, and whose calls these are. A page that a route gives properties needs them from the setup as well:

```tsx
const Signed = createContext<Session | undefined>(undefined);
const useSession = () => use(Signed)!;

export default defineSetup({
  // `Gate` signs in and provides `Signed`. See "The real server" below.
  wrapper: ({ children, place }) => (
    <ScreenRouter place={place}>
      <Gate>{children}</Gate>
    </ScreenRouter>
  ),
  // The shell is inside of the wrapper, so it can read its contexts.
  shell: ({ children }) => (
    <Shell session={useSession()} onSignOut={() => {}}>
      {children}
    </Shell>
  ),
  screens: {
    "src/pages/settings.tsx": {
      render: ({ Screen, props }) => (
        <Screen {...props} session={useSession()} />
      ),
    },
  },
});
```

### Route objects

With route objects, `ScreenRouter` can take them, and a page has its loaders. The guards and layouts come from the same place. The outermost one that draws something is the shell, so `shell` is `true`:

```tsx
import { routes } from "../src/routes";

export default defineSetup({
  wrapper: ({ children, place }) => (
    <ScreenRouter place={place} routes={routes}>
      {children}
    </ScreenRouter>
  ),
  shell: true,
});
```

For routes in JSX, `routes={createRoutesFromElements(…)}` does the same.

### Check its types

The packages have the types of the setup, the router and the configuration. Add both files to the `tsconfig.json` of the app, and `tsc` checks them with everything else:

```json
{ "include": ["src", "studio", "nox-studio.config.ts"] }
```

Everybody who runs `tsc`, also CI, then needs `@lesomnus/nox-studio` in `devDependencies`. If only some people install it, leave `include` as it is and give Studio its own `studio/tsconfig.json`, which they check with `tsc -p studio`:

```json
{ "extends": "../tsconfig.json", "include": [".", "../nox-studio.config.ts"] }
```

An app that checks these files for everybody, but leaves the installation of Studio to those who use it, needs declarations in its place. Keep them in a file such as `studio/nox-studio.d.ts`, and take it away once Studio is in `devDependencies`:

```ts
declare module "@lesomnus/nox-studio" {
  export function defineConfig<T extends object>(config: T): T;
  export function defineSetup(setup: {
    wrapper?: import("react").ComponentType<any>;
    shell?: import("react").ComponentType<any> | true;
    screens?: Readonly<Record<string, object>>;
  }): object;
}
declare module "@lesomnus/nox-studio/react-router" {
  export const ScreenRouter: import("react").ComponentType<any>;
}
```

### Without a setup

Without a setup file, Studio looks at what `main.tsx` imports and wraps, says what a screen does not get, and offers to write the file.

## Data in screens

Three ways, from the least to the most. An app can use all of them.

| Way                                             | Good for                               | Needs                      |
| ----------------------------------------------- | -------------------------------------- | -------------------------- |
| [Example properties](#example-properties)       | Views, and rare situations             | Nothing                    |
| [A sandbox in the page](#a-sandbox-in-the-page) | Pages that read and write, for anybody | A server that runs in wasm |
| [The real server](#the-real-server)             | Pages with the data of a dev server    | That server, and a sign-in |

### Example properties

`props` in the setup is for everybody. **Preview states** in Properties is for one person and takes JSON: _Empty_, _Loading_, _Error_. **Compare states** shows them side by side.

#### Examples for Edit component

When you open a component from a page, Studio keeps the props of the selected instance. A frame reload can restore a name or an alias, but it loses React elements and callbacks. Supply those props in the setup so the designer can still see the avatar when editing the link.

```tsx
// studio/setup.tsx
import { defineSetup } from "@lesomnus/nox-studio";
import { Avatar } from "../src/avatar";

export default defineSetup({
  componentExamples: {
    "src/links.tsx#NameLink": {
      alias: "admin",
      icon: <Avatar name="Ada" />,
    },
  },
});
```

Use the path from `root`, a `#` and the component name in the source. Use `#default` for a default export without a name of its own. Each component in a file can have its own examples. A key that fits no component is ignored, without a message.

With `memo` and `forwardRef`, the name is that of the constant: `NameLink` for `const NameLink = memo(function Link() {…})`. For `export default memo(Link)` it is `Link`, and for a function written inside of `export default memo(…)` it is `default`, also if that function has a name. Studio cannot open `const NameLink = memo(Link)` by itself, so it has no examples.

A file that is open as a screen gets `screens[…].props` only. **Edit component** uses both if the component is the main one of its file, and `componentExamples` wins. For the other components of the file it uses `componentExamples` only. After a reload, an example replaces React elements and callbacks that are props themselves. Those further inside, such as a callback in an object, stay placeholders.

These examples fill missing props and replace top-level slot placeholders and callbacks lost on reload. The selected instance keeps its live and restorable values, including `false` and `null`. Explicit **Preview states** values take priority. Examples stay in the preview frame and leave the page and its source unchanged. Without an example Studio keeps the usual placeholder.

### A sandbox in the page

A sandbox is the server of the app compiled to WebAssembly, with its database, inside of the page. [payday](https://github.com/lesomnus/payday) makes one for its apps. Start it in the setup, once, in a module and not in a component, so that it goes on from page to page:

```tsx
// studio/setup.tsx of a payday app with `pd sandbox init`
import { Suspense, use, type ReactNode } from "react";
import { Provider } from "@lesomnus/payday/react";
import { withHeaders } from "@lesomnus/payday/sandbox";
import { defineSetup } from "@lesomnus/nox-studio";
import { start } from "../src/sandbox.js";
import { open } from "../src/store.js";

const box = start({ mode: "shared" });
const stores = new Map<string, ReturnType<typeof open>>();
function storeOf(who: string) {
  const known = stores.get(who);
  if (known) return known;
  const store = box.then((b) =>
    open(
      withHeaders(b.transport, { authorization: `Plain ${who}` }),
      `studio:${who}@${b.state.generation ?? ""}`,
    ),
  );
  stores.set(who, store);
  return store;
}

function Signed(props: { who: string; children: ReactNode }) {
  const app = use(storeOf(props.who));
  return <Provider app={app}>{props.children}</Provider>;
}

export default defineSetup({
  wrapper: ({ children, place }) => {
    const { searchParams } = new URL(place.path, location.origin);
    return (
      <Suspense fallback={<p>Starting the sandbox…</p>}>
        <Signed who={searchParams.get("as") ?? "@acme/admin"}>
          {children}
        </Signed>
      </Suspense>
    );
  },
});
```

- **Use `mode: "shared"`.** Every frame on the canvas is a page of its own. In this mode one of them runs the server, the others talk to it, and the data stays in the browser. **Compare widths** shows the same data in each frame, and an edit or a reload does not reset it. With a server for each tab, every frame would have its own data and lose it at a reload.
- **Headers.** The database needs `SharedArrayBuffer`, which a browser gives only to a page with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy`. payday has you put them into `server.headers` of `vite.config.ts`. Studio takes them from there, for itself and for the frames. `crossOriginIsolation` in the configuration of Studio does the same without them.
- With `require-corp`, pictures and fonts from other sites load only if that site allows it. `credentialless` loads them without cookies, and not in Safari.
- Workers, WebAssembly, `BroadcastChannel`, Web Locks and the private file system work with the default setting of the network.
- The frames have an origin of their own, `screen.localhost`. The data on the canvas is not that of the app in another tab.
- After a change of the Go code, build the module again (`go tool pd sandbox build .`) and reload Studio.

Not every payday app can do this. A server that links native database drivers, or needs a network, does not build for WebAssembly, and `pd sandbox build` names the package in the way. Use [the real server](#the-real-server) until the server builds.

### The real server

If the Vite configuration has a `proxy`, screens reach the server through Studio as the app does through `npm run dev`:

```sh
LOFT_ADDR=http://127.0.0.1:8080 npx nox-studio   # whatever variable your vite.config.ts reads
```

A designer then does this:

1. Start the server of the app, with example data.
2. Start Studio as above.
3. Choose **Preview** and **sign in with a password account** on the canvas. Go back to **Design**.

The session stays over reloads. **Sign-in through another site (SSO, OIDC, SAML) does not work in a frame.** The dev server needs an account with a password.

The setup has to show the form, since that of the app is usually in `main.tsx`. Ask the server who is signed in, and show a form if nobody is:

```tsx
function Gate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | "out">();
  const check = async () => {
    const answer = await fetch("/session");
    setSession(answer.ok ? await answer.json() : "out");
  };
  useEffect(() => void check(), []);
  if (!session) return null;
  if (session !== "out") return <Signed value={session}>{children}</Signed>;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await fetch("/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            Object.fromEntries(new FormData(e.currentTarget)),
          ),
        });
        await check();
      }}
    >
      <p>Choose Preview, and sign in to the dev server.</p>
      <input name="login" autoComplete="username" />
      <input name="password" type="password" autoComplete="current-password" />
      <button>Sign in</button>
    </form>
  );
}
```

- Studio changes `Set-Cookie` of a proxied answer to `SameSite=None; Secure; Partitioned`, because the browser would drop the cookie in a frame otherwise. The server gets it as always.
- A server on another origin needs `frameNetwork` and `frameHosts`. Studio asks when a screen tries to reach it. A proxy is easier.
- Preview really calls the server. Never use one with data that matters.

### Camera and microphone

Studio keeps both off. A page that asks for the camera gets a picture that says “Camera”, and a page that asks for the microphone gets silence, so that its layout is there without a request to the person. To scan something for real, name what the screens may use, and start Studio again:

```ts
export default defineConfig({ devices: ["camera"] });
```

The browser then asks the person, once for all screens. If `server.headers` of the Vite configuration has a `Permissions-Policy` that takes the camera from the app, its screens do not get it either.

### Do clicks write?

**In Design, no.** A click selects an element, and the app never hears of it. **In Preview, yes.** A button does what it does in the app, and the data changes. Holding `Ctrl/Cmd+Alt` in Design is Preview for as long as you hold it.

What a page does by itself while it is drawn, such as loading a list in an effect, happens in both. A page that writes when it opens, such as one that marks messages as read, does so in Design too, once for each frame.

### Other people, and other situations

The setup decides what an address means, so a page can have variants without a change of its code. This one shows a page as somebody else with `?as=Mina`, and in situations that a server is rarely in with `?data=empty`, `loading` and `error`:

```tsx
function clientAt(path: string): Call {
  const query = new URL(path, location.origin).searchParams;
  const call = backendAs(query.get("as") ?? "admin");
  switch (query.get("data")) {
    case "empty":
      return async (method) => (method === "session" ? call(method) : []);
    case "loading":
      return (method) =>
        method === "session" ? call(method) : new Promise(() => {});
    case "error":
      return (method) =>
        method === "session"
          ? call(method)
          : Promise.reject(new Error("The server does not answer."));
    default:
      return call;
  }
}
```

`Call` is however your app calls its server. The wrapper makes it from the address:

```tsx
wrapper: ({ children, place }) => (
  <BackendProvider call={useMemo(() => clientAt(place.path), [place.path])}>
    {children}
  </BackendProvider>
),
```

If the app makes its client in a module, there is nothing to pass. Replace `window.fetch` in the setup instead, and answer by the address of the page. For Connect with JSON, `{}` is an empty answer:

```tsx
let empty = false; // The wrapper sets it from `place.path`.
const real = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(
    input instanceof Request ? input.url : input,
    location.href,
  );
  return empty && /Service\/(List|Search)$/.test(url.pathname)
    ? Response.json({})
    : real(input, init);
};
```

To keep such an address, press **Esc** so that nothing is selected, choose **Add a preview state…** in Properties, and fill in a name and the address. The menu with the name of the state, in the toolbar, switches between them. **Compare states** in the same menu shows the page for an admin, for a member, empty and with an error, next to each other.

## How a designer works

1. **Start with `npm run studio`** and choose a screen in the menu or with `Ctrl/Cmd+O`.
2. **Change it.** Click an element and use its handles or Properties. Drag, `Insert`, double-click a text. Each change is in the file at once, and `Ctrl/Cmd+Z` takes it back.
3. **Go from the page to what you change.** A page that loads data often has only one layer, its view. Choose **Edit …** in Properties, double-click it or press `Enter`. The same opens any component of the app by itself, with the properties of that place, and says how many places use it. `Esc` goes back.
4. **Make a component** of what repeats with **Create component…** in the menu of a layer.
5. **Compare widths** next to the width of the frame shows a phone, a tablet and a desktop at once.
6. **Try it in Preview** (`P`), and return with `Ctrl/Cmd+E`.
7. **Look at the changes in git** and commit them, as with any other change.

A developer can have the same file open in an editor. Studio follows what is saved there, and keeps the layers selected.

A value with `<>` in Layers comes from code. Studio locks it and leads to its line.

**Shared** means that the code has something once and shows it in several places, such as the status in a table and in the list for phones. **Edit all uses** changes it in all of them.

## What Studio writes

| Where                                 | What                                                                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The TSX file that is open             | Every change, and nothing around it. Imports come and go with their components                                                          |
| Files of components, and style sheets | Only if you edit that component or that rule                                                                                            |
| New files                             | Only with **New screen**, or when you let Studio write a style sheet or the setup                                                       |
| `nox-studio.config.ts`                | Only when you allow a host or change the network                                                                                        |
| `.nox-studio/`                        | The journal, a cache of types and preview states. git ignores the directory by itself. Do not commit it: `agent.json` is for this start |

Commit `nox-studio.config.ts`, the setup and the entry in `package.json`. Studio never commits, never writes outside of `root`, and never adds an import of itself to the app. Addresses, widths, preview states and the data of a sandbox do not get into any file of the app.

A new page or view needs no change of these files, as long as `screens` has a pattern that fits, the router has the page, and the setup collects the examples, for example with `import.meta.glob("../src/**/examples.ts", { eager: true })`.

## Configuration

`nox-studio.config.ts` is optional, and so is every key. The patterns of `screens` and the files in the keys of `components` start from `root`. Every other path starts from the directory of the configuration. Without `root`, that is the same.

| Key                    | Meaning                                                                                                                                                                                                                                | Example                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `screens`              | The files in the menu: patterns, from `root`. Default: every TSX file                                                                                                                                                                  | `["src/pages/**/*.tsx"]`              |
| `screen`               | The one to start with. `npx nox-studio <file>` does the same. Default: the first of `screens` that exports a component, and one with a default export before the others                                                                | `"src/pages/dashboard.tsx"`           |
| `setup`                | [The setup file](#the-setup-file). Issues tells you if it does not exist. Default: none                                                                                                                                                | `"studio/setup.tsx"`                  |
| `root`                 | Studio opens and writes only files below it. Default: the directory of the configuration                                                                                                                                               | `"apps/web"`                          |
| `vite`                 | Another Vite configuration, as a path or an object, or `false` for none. Default: `vite.config.*` next to this file                                                                                                                    | `"vite.studio.config.ts"`             |
| `port`                 | Default: 6010, or the next free one. Also `--port`                                                                                                                                                                                     | `6020`                                |
| `stateDir`             | Default: `.nox-studio` in `root`                                                                                                                                                                                                       | `"../.nox-studio"`                    |
| `frameNetwork`         | Where the code of the screens may go. `same-origin`: only to Studio, with its proxies. `listed`: to `frameHosts` too. `open`: anywhere. Also `NOX_STUDIO_FRAME_NETWORK`. Default: `same-origin`, or `listed` if there are `frameHosts` | `"listed"`                            |
| `frameHosts`           | The hosts for `listed`. Also `NOX_STUDIO_FRAME_HOSTS`, with commas. Default: none                                                                                                                                                      | `["localhost:8080", "*.example.com"]` |
| `crossOriginIsolation` | For `SharedArrayBuffer`: `true` or `"require-corp"`, `"credentialless"`, `false`. Default: what `server.headers` of the Vite configuration say                                                                                         | `true`                                |
| `devices`              | What the screens may use of this computer: `"camera"`, `"microphone"`. Default: [nothing](#camera-and-microphone)                                                                                                                      | `["camera"]`                          |
| `tailwind`             | Experimental. Writes classes of Tailwind 4. Also `NOX_STUDIO_TAILWIND`. Default: `false`                                                                                                                                               | `true`                                |
| `components`           | What types do not tell about components of the app: a name, example properties, where they can be. The files in the keys start from `root`                                                                                             | `{ "src/ui/card.tsx#Card": { … } }`   |

With `root`, for an app in a repository with others, the two kinds of paths are different:

```ts
export default defineConfig({
  root: "apps/web",
  // From the directory of this file.
  screen: "apps/web/src/pages/dashboard.tsx",
  setup: "apps/web/studio/setup.tsx",
  vite: "apps/web/vite.config.ts",
  // From `root`.
  screens: ["src/pages/**/*.tsx"],
  components: { "src/ui/card.tsx#Card": { label: "Card" } },
});
```

The configuration for an app such as [Loft](https://github.com/lesomnus/loft), with pages on a server and views on examples:

```ts
export default defineConfig({
  screens: ["src/app/*.view.tsx", "src/pages/**/*.tsx"],
  screen: "src/pages/dashboard/dashboard.view.tsx",
  setup: "studio/setup.tsx",
  components: {
    "src/components/status.tsx#Status": {
      label: "Status",
      group: "Loft",
      props: { word: "In use", tone: "success" },
      hidden: ["testId"],
    },
  },
});
```

`README.md` of `@lesomnus/nox-studio` has every option of `components`, and the assistant, with Claude or Codex, and Tailwind.

## Coding agents

An agent that writes screens has to know how Nox is meant. The package has the rules for it. Add this to the `CLAUDE.md` or `AGENTS.md` of the app:

```md
The UI uses `@lesomnus/nox`. Read `node_modules/@lesomnus/nox/llms.txt` before you change a page,
and find components in `node_modules/@lesomnus/nox/docs/components.md`. Layout primitives arrange a
page. Do not create components unless somebody asks for one. Designers edit these files with Nox
Studio: write values as literals in JSX, not computed ones, where a designer should change them.
```

An agent can also work in Studio, on the screen that a designer has open. `npx nox-studio mcp --config` prints the entry for its configuration.

## Troubleshooting

| What you see                                                     | What to do                                                                                                 |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `useNavigate() may be used only in the context of a <Router>`    | Give the wrapper a `ScreenRouter`                                                                          |
| The page has no styles                                           | Import the global style sheets in the setup                                                                |
| “not found” on a page with a parameter                           | Its address has `1` as the identifier. Put a real one into **Address**, or into `screens` of the setup     |
| The setup shows a sign-in form, and clicks on it select elements | Switch to **Preview** and sign in there                                                                    |
| `401` or `502` in the terminal                                   | The server of the proxy does not run, or the variable for its address is not set                           |
| `SharedArrayBuffer is not defined`                               | The headers are missing. Set `crossOriginIsolation: true`                                                  |
| “The worker itself failed” with payday                           | Keep `optimizeDeps: { exclude: ["@lesomnus/grpc-dgram"] }` in `vite.config.ts`                             |
| A view shows only data, and nothing can be typed over            | Another width may show its table. See [Tables and lists from data](#tables-and-lists-from-data)            |
| Every frame has other data                                       | The sandbox runs once for each tab. Use `mode: "shared"`                                                   |
| “needs example properties”                                       | [A page and its view](#a-page-and-its-view)                                                                |
| `react-router` is not found, with pnpm                           | Install `react-router` next to `react-router-dom`, in the same version                                     |
| Studio asks about the network                                    | The page calls another origin. Allow the host, or add a proxy to `vite.config.ts`                          |
| “outside of Vite serving allow list”, or a file is refused       | Studio does not serve apps in a directory below `node_modules/.cache`. Move the app                        |
| The first start wants Rust                                       | The archive has no edit server for this computer. Install Rust, or name a built one in `NOX_STUDIO_SERVER` |
| An older or newer Nox                                            | Take both archives from the same release                                                                   |

A page with a strict Content Security Policy: see [Content Security Policy](content-security-policy.md). It concerns the app, and not Studio.
