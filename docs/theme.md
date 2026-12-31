# ThemeProvider

ThemeProvider owns document-wide light/dark/system resolution and exposes a
reactive `useTheme()` hook. Components still work with the default dark CSS
palette without a provider; the hook requires a provider.

```tsx
import { ThemeProvider, useTheme } from "@lesomnus/nox";

<ThemeProvider>
  <App />
</ThemeProvider>;

function Appearance() {
  const { theme, preference, setPreference } = useTheme();
  return (
    <button onClick={() => void setPreference("system")}>
      {preference} ({theme})
    </button>
  );
}
```

`preference` is `light | dark | system`; `theme` is the resolved `light | dark`.
The default preference is dark. `defaultPreference` changes the missing/invalid
storage and initial-render fallback. System mode follows OS changes, including
changes while the page is open, without writing a resolved value to storage.

The provider synchronizes `data-ui-theme`, the compatible `data-theme` attribute,
and the native `color-scheme` on document.documentElement. Menus/dialogs portaled
to body share the same CSS tokens. Use one provider per document. Unmount restores
the previous root attributes and inline color scheme and removes subscriptions.

Nox bundles Geist for prose and Geist Mono for fixed-width text. Applications
can set `--ui-font-sans` and `--ui-font-mono` to choose their own font families,
and import `@lesomnus/nox/styles-core.css` to leave the font files out. See
[Content Security Policy](content-security-policy.md#fonts).

## Accent

The button for the main action, `Button variant="solid"`, is neutral. Two tokens give it a
color, once for the whole app:

```css
:root {
  --ui-accent-background: #2563eb;
  --ui-accent-color: #ffffff;
}
```

The colors for hovering and pressing are mixed from both. Set them together, and choose
a text color with a contrast of at least 4.5:1 on the background. For another pair in
light mode set them again in `:root[data-ui-theme="light"]`. `danger` keeps its own color, and
no other component changes. `--ui-brand-color` is a separate token, for highlights such
as a heatmap, and does not color buttons. To use one color for both, write
`--ui-accent-background: var(--ui-brand-color)`.

## The scale of data

Tables, a `DescriptionList`, a `Form`, the labels of fields and a `Stat` show many small
texts beside the text of the page, which is 16px. They share two sizes:

| Token                       | Default           | For                                                                      |
| --------------------------- | ----------------- | ------------------------------------------------------------------------ |
| `--ui-data-font-size`       | `0.8125rem`, 13px | The value: a cell, a value of a list, the label of a `Stat`              |
| `--ui-data-label-font-size` | `0.75rem`, 12px   | What names it or adds to it: a header, a label, a hint, a second line    |
| `--ui-font-size-xs`         | `11px`            | `Badge size="xs"`, `Text size="xs"` and a table with `density="compact"` |

[Tables](table.md#text-size) have tokens of their own, which follow these two.

## Focus rings

Controls draw a 1 px stroke with a softer halo that extends to 3 px. The
visible edge expands outward on focus and retracts on blur. The ring appears
immediately with reduced motion and uses the system highlight in forced colors.

Custom controls can use `data-nox-focus-ring=""` on the focusable element.
Use `data-nox-focus-ring="inset"` on a surface that would clip its ring and set
`--ui-focus-ring-radius` to match the surface radius. Add
`data-nox-focus-group=""` to draw the ring around a surface when its direct
child input has keyboard focus. Use `--ui-control-shadow` for an existing
shadow so it can be drawn together with the ring.

## Storage

The default adapter stores the plain preference string in localStorage under
`nox.theme`. This is separate from an application's settings document. Writes
notify same-tab adapters, and native storage events synchronize other tabs.
Clearing/removing the key restores the default preference. To namespace the key:

```tsx
const storage = createLocalStorageThemeStorage("my-app.theme");
<ThemeProvider storage={storage}>
  <App />
</ThemeProvider>;
```

Inject any backend implementing `ThemeStorage`:

```ts
interface ThemeStorage {
  read(): unknown | Promise<unknown>;
  write(preference: ThemePreference): void | Promise<void>;
  subscribe?(listener: () => void): () => void;
}
```

`read` returns a preference, null/undefined for missing data, or an invalid value
which falls back to defaultPreference. A notification rereads the backend; it
does not write the value back. Keep adapter identity stable (module constant or
useMemo), and return an unsubscribe function when implementing subscriptions.
Both asynchronous server backends and synchronous stores work. The backend owns
its format, transport and notifications; Nox owns theme state and OS tracking.

```tsx
const storage: ThemeStorage = {
  read: () => settings.theme,
  write: (preference) => settings.setTheme(preference),
  subscribe: (notify) => settings.subscribe(notify),
};
<ThemeProvider storage={storage}>
  <App />
</ThemeProvider>;
```

cxz injects an adapter to its existing SettingsStore. Its value remains
`ui.theme` in the JSON document at localStorage key `settings`; unrelated settings
and existing cross-tab synchronization are preserved. It does not migrate or
duplicate the setting into nox.theme.

## Async state and errors

The hook also exposes `ready`, `saving`, and `error: Error | null`.
setPreference applies immediately and resolves to a success boolean after
persistence. Failed or denied storage keeps the in-memory theme usable and
exposes the error; it does not cause an unhandled rejection or claim success.
The host chooses how to display/retry failures.

Writes are ordered, and stale async reads cannot overwrite a newer selection.
Storage is not accessed while importing or server-rendering the provider.
SSR uses defaultPreference (system resolves to dark) until client initialization;
an asynchronous backend shows that fallback until its read completes. Backend
writes already requested may finish after unmount, but disconnected reads are
ignored and no React subscriber remains.

Monaco and other non-CSS renderers can consume useTheme().theme explicitly.
UIProvider remains the separate localization provider. Its `effects` chooses how much Nox draws,
see [Effects](effects.md).

See **Providers/ThemeProvider** for default localStorage, custom in-memory storage,
asynchronous storage and cleanup examples.
