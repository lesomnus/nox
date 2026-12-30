# DangerZone

The part of a page for actions that destroy something, at its end.

```tsx
<DangerZone title="Danger zone">
  <DangerZoneRow
    label="Archive this workspace"
    description="Nobody can change it until you restore it."
    action={
      <ConfirmButton
        danger
        variant="outline"
        confirmationLabel="Confirm: archive"
        onConfirm={archive}
      >
        Archive
      </ConfirmButton>
    }
  />
</DangerZone>
```

It is a `section` with the name of its `title`. `titleAs` is the level of the heading,
`h2` by default. `DangerZoneRow` has a `label`, a `description` and an `action`, which
goes below the text when there is no room beside it.

The zone only arranges: **it does not ask before an action**. Use one of these:

- `ConfirmButton` for something that can be undone. The second press acts.
- A `Button` that opens a [`Dialog`](dialog.md#confirm-a-deletion) for something that
  cannot be undone. Write "…" at the end of its text and `aria-haspopup="dialog"`.

Give the buttons in `action` the property `danger`, which also colors their border.
Without it only their text takes the color `danger` of the theme. Say in the
description what is lost and whether it can be undone.
