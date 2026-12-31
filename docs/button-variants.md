# Button variants

```tsx
<Button>More options</Button>
<Button variant="solid">Save changes</Button>
<Button variant="outline">Cancel</Button>
<Button danger>Delete project</Button>
<Button iconOnly aria-label="Menu">
  <MenuIcon />
</Button>
<Button effect="none">Without ink</Button>
<Button effectOptions={{ color: [0.4, 0.65, 1, 0.12], duration: 1200 }}>
  Custom ink
</Button>
<Button effectOptions={{ sparkleColor: [0.6, 0.6, 0.6, 0.2] }}>
  Softer sparkles
</Button>
```

- `default`: transparent until hovered, for quiet actions beside others, such as in a
  toolbar or a row. In the actions of a `PageHeader`, an `EmptyState` or an `Alert` and in
  the footer of a `Dialog` or a `Card` it has the thin border of `outline` by itself.
- `solid`: neutral filled surface, for actions that need more presence.
- `outline`: transparent surface with a thin inset border. **Use it for a secondary action
  that stands alone**, such as "Cancel" at the end of a form or "Export" above a list.
  Without a border nobody sees that the word can be pressed.
- `toolbar`: existing compact icon-button dimensions.

`danger` is for an action that deletes or cannot be undone. It combines with every
variant: `solid` has the colors of a confirmation (`--ui-confirm-button-background`
and `--ui-confirm-button-color`), the others the text color
`--ui-action-error-color`. Color is not enough for everybody, so the label says what
happens.

`iconOnly` makes a square for one icon: 32px, or what `size` says, and 24px with
`toolbar`. It needs an
`aria-label` or `aria-labelledby`. Without a name the console shows a warning.
ButtonAnchor takes both properties as well.

`size="compact"` is 28px high with smaller text and less padding, between the 24px of
`toolbar` and the default of 32px. Use it for an action beside a heading, in a row of a
list or in a table. A button at the end of a form or a dialog keeps the default size.

`size="large"` is 44px high, or as high as an input beside it if the text of the app is
larger. Use it on a screen that is used with a finger, such as to scan or to count. The
inputs of a [`FormField`](form.md) are that high in every app, and so are the
[number, date and file fields](input-fields.md), so there is no size to set for them and
no provider for touch. A page that is large only on a phone chooses the size itself:

```tsx
<Button size={narrow ? "large" : "default"} variant="solid">
  Hand over
</Button>
```

Button has `type="button"` by default, so it does not submit the form around it. Write
`type="submit"` on the one that does. A form with several fields also needs that one
for Enter in a field to submit.

`default`, `solid` and `outline` share dimensions and label alignment. The inset
border adds no width or padding. All variants share keyboard focus, native
disabled behavior, the pressed content scale and the controlled `loading` state.
`effect` defaults to `"sparkle"`; `"none"` disables the ink and uses the variant's
pressed background. Sparkle starts at the pointer position or keyboard center,
holds while pressed, and fades on release, cancellation, blur or loss of window
visibility. Release outside the button keeps native click cancellation intact.
No canvas is allocated before interaction. Disabled/loading buttons do not start
ink; changing either state releases existing ink so it can finish. Switching the
effect off clears active overlays immediately. A quick press/release still plays
the remaining expansion and fade to completion.

The neutral ink follows the theme. `effectOptions` accepts `color` (normalized
RGBA), `sparkleColor` (independent normalized RGBA), `duration`, `centerMotion`
and `seed`. Color's alpha controls ink strength; sparkleColor's alpha controls
sparkle strength and zero hides only the sparkles. Button defaults to white
sparkles with alpha `0.5`; an explicit `effectOptions.sparkleColor` overrides
that default. Effects never intercept
input, resize the button, scale with the label, or cover its text and icons.
Expanded ink stops drawing; completed overlays release their GPU resources.
Caller event handlers remain active, and preventing default on pointer/key down
also prevents the ink. Native form submission, refs and keyboard activation are
preserved.

Filled and outlined variants have distinct hover and, with `effect="none"`,
pressed backgrounds. With sparkle, the background stays at its existing
normal/hover color so the ink supplies the pressed highlight.
Colors follow the dark/light shade tokens; no brand color is implied. Set the
[accent tokens](theme.md#accent) to give `solid` the color of your brand.
Hover backgrounds ease in and out; reduced motion removes that transition.

Customize the semantic tokens on a root or container:

| Role                       | Token                                   |
| -------------------------- | --------------------------------------- |
| Default/toolbar hover      | `--ui-button-hover-background`          |
| Background transition      | `--ui-button-background-duration`       |
| Solid background           | `--ui-button-solid-background`          |
| Solid hover background     | `--ui-button-solid-hover-background`    |
| Solid pressed background   | `--ui-button-solid-active-background`   |
| Accent of solid            | `--ui-accent-background`                |
| Text on the accent         | `--ui-accent-color`                     |
| Outline border             | `--ui-button-outline-border`            |
| Outline hover border       | `--ui-button-outline-hover-border`      |
| Outline hover background   | `--ui-button-outline-hover-background`  |
| Outline pressed background | `--ui-button-outline-active-background` |

Text and icons inherit the host color. Storybook **Button → Variants** compares
normal, loading and disabled states; **Solid** and **Outline** allow interactive
prop controls.
**No Effect**, **Custom Ink** and **Effect Interaction** demonstrate opting out,
customizing playback and preserving event/form/ref behavior.

## Destructive actions and toggles

Use `danger`, and ask before something that cannot be undone, with a [Dialog](dialog.md) or a `ConfirmButton`.

```tsx
<Button danger variant="outline" onClick={() => setOpen(true)}>
  Delete account
</Button>
<ConfirmButton
  type="button"
  confirmationLabel="Press again to remove Lin Wu"
  onConfirm={remove}
>
  Remove
</ConfirmButton>
```

The first press of `ConfirmButton` changes its color, and `confirmationLabel`
becomes its name and its hint. The second press calls `onConfirm`. Leaving the
button or Escape cancels. The visible text stays the same, so use a Dialog when the
consequences need words.

`ToggleButton` stays pressed. It takes `pressed` and `onPressedChange`, or
`defaultPressed`.
