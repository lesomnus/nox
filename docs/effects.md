# Effects

Nox draws ink on a press, a blur behind menus and dialogs, and short motion when they open.
A graphics card does this for almost nothing. Without one the processor draws every frame of
it: in a virtual machine, over a remote desktop, in a test runner, or with a blocked driver.

Nox finds that out by itself, once for each document and after the first paint, and draws
less there. An app needs no code for it. To choose for everybody, set `effects`:

```tsx
import { UIProvider } from "@lesomnus/nox";

<UIProvider effects="reduced">
  <App />
</UIProvider>;
```

| `effects`   | What Nox draws                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `"auto"`    | `"full"`, or `"reduced"` without a graphics card. This is the default                                                      |
| `"full"`    | Everything, on every machine                                                                                               |
| `"reduced"` | No ink and no WebGL, even surfaces instead of a blur, no endless decoration, no motion of menus, dialogs and button colors |
| `"off"`     | As `"reduced"`, and a pressed button does not shrink                                                                       |

The setting is for the whole document, because menus and dialogs are outside of the element
that opens them. With several providers the last one that sets `effects` decides. The root
element has `data-nox-effects="reduced"` or `"off"` meanwhile, for the style sheets of an app:

```css
:root[data-nox-effects] .my-glass {
  backdrop-filter: none;
}
```

`prefers-reduced-motion` works beside it. It stops motion for a person who asked the system
for that, and keeps the blur.

## How it finds out

The browser is asked for a WebGL context without a "major performance caveat", and for the
name of what draws it. No such context, or a name such as SwiftShader or llvmpipe, means that
the processor draws. The context is closed a few seconds later. A browser without any WebGL counts as
one without a graphics card. Use `effects="full"` if you know better.

## What it costs

`e2e/effects-cost.spec.ts` compares Nox with the same page in plain HTML in a browser without
a graphics card, and fails if a dialog or a press costs much more, or if anything is still
drawn a second after an effect.

One WebGL context draws all ink of a document. The first context of a page and the shader can
hold it up for 400ms with a graphics card, so Nox makes them when the page has nothing else to
do, and lets the driver compile beside the page. A press before that has no ink and waits for
nothing. The context stays while somebody looks at the page, draws nothing without ink, and
closes a minute after the page is hidden.

Ink stops when a modal dialog covers it or when it is scrolled out of view, because the blur
of the dialog would be drawn again for each of its frames.
`Button` has `effect="none"` for a single button.

In your own tests, `effects="off"` or Playwright's `reducedMotion: "reduce"` leaves less to
wait for. The screenshots of a test runner show `"reduced"` unless you set `effects="full"`.
