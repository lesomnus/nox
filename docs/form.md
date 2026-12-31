# Form

`Form` presents always-editable fields using the same layout and typography as
`DescriptionList`. Its control surfaces follow the cxz session/account creation
forms: 12px padding, 10px radius and shade-17 background. On a surface, such as a Card
or a Section, a control has no visible resting border, and directly on the page a 1px
outline.
Keyboard focus has a 2px outline with a 2px offset.
Layout styles are shared with `DescriptionList`; they are not separate copies.
Design values live in the CSS and theme tokens.

```tsx
<Form onSubmit={save}>
  <FormField label="Name" htmlFor="name" required>
    <input id="name" name="name" required />
  </FormField>
  <FormField label="Status">
    <ValueMenu
      label="Status"
      alignItemWithTrigger
      value={status}
      options={options}
      choose={setStatus}
    />
  </FormField>
  <FormField label="Description" htmlFor="description" fullWidth>
    <textarea id="description" name="description" />
  </FormField>
</Form>
```

`columns` selects a single or double column layout. `FormField.fullWidth` spans
the available columns. A native `input`, `textarea` or `select`, a `Checkbox`, a
[`DatePicker`](date-picker.md#in-a-form), or a `ValueMenu` (also `IconValueMenu` and `PrefixValueMenu`) that is the only child is
labelled without further props. A click on the label focuses the menu and does not
open it, as with a native `select`. The menu keeps its own `label` as its accessible
name, so give both the same words. Use `htmlFor` with the control's `id` when there is
more than one child. For other controls the visible label is plain text.
For a number, a date, a time or a file there are [fields with their own
input](input-fields.md), which look the same and need no FormField.
For a checkbox with its text beside it, such as a consent, use
[`CheckboxField`](control-field.md) instead of a `Checkbox` in a FormField.

`FormField.required` adds a star next to the label. Apply `required` to a
native input to enable its validation. `FormField.dirty` gives the control the
border of a changed value.

`FormField.hint` shows help below the control. `FormField.error` takes its place, in
the color of an error, and marks the control invalid. Both describe the control for a
screen reader (`aria-describedby`), next to a description of its own. With several
controls in one field, or a control that Nox does not know, they describe the group.
A control with `aria-invalid` has a border in the color of an error, with or without
`error`. An error is not announced when it appears. Move the focus to the first
invalid control when a form is sent.

```tsx
<FormField
  label="Email"
  hint="Used to sign in."
  error={invalid && "Enter a full address."}
>
  <input type="email" name="email" />
</FormField>
```

Use `as="fieldset"` to group fields inside an existing form, including a native
`disabled` group. Native form attributes, event handlers and refs are forwarded.
FormField also works outside Form, for example in a [Stack or a Grid](primitives.md).
There the controls use the font of the page, and in Form a 13px one.

The control's background is almost the color of the page (`canvas`), so there it has
the outline `--ui-form-control-outline`. A Card, Section, Dialog, menu or
`<Stack background="surface">` around it switches the outline off.

The [sizing properties](primitives.md#wrapping-rows) of FormField set the width of the
control: `width={200}` is 200px. Leave the width out in a column or a Grid, where the
field fills by itself. In a row use `width="fill"`, and add `minWidth` in a row that
wraps.

Give the button that submits `type="submit"`, because the default of Button is
`"button"`. Enter in a field uses that button as well. A button outside the form also
needs the form's `id` in its `form` attribute.

Submission, validation, values, network requests and error messages belong to
the caller. No form state or schema library is required.

`--ui-form-control-background`, `--ui-form-control-border`, `--ui-form-control-outline`,
`--ui-form-control-radius`, `--ui-form-control-padding-block` and
`--ui-form-control-padding-inline` customize the surface. The border token defaults
to transparent; setting a color adds an inset stroke without changing geometry.

FormField's label stays one radius inside the control's left edge, at the end of
the rounded corner, even when the radius is customized. Input text padding is
independent of that alignment. Controls extend across this label inset while
staying within their column; vertical spacing leaves the label clear of the input.
ValueMenu uses the same height and text inset as native inputs. DescriptionList
and EditableValue retain their existing compact layout.

See `Components/Form/Default` for the fields and `Components/Form/InCard`
for a dialog-style form with a pair of value menus and full-width text fields.

## Spacing before actions

Keep Cancel and Save together in a final row. Leave more space above that row
than between fields. For example, with 12px between fields, use
`var(--ui-form-actions-gap)` (24px by default) between the last field and the
action row. Keep the gap between the buttons small.

```tsx
<Stack gap="var(--ui-form-actions-gap)">
  <Form
    id="settings"
    onSubmit={save}
    style={{ marginBlock: 0, rowGap: "calc(3 * var(--ui-space))" }}
  >
    <FormField label="Name">
      <input name="name" />
    </FormField>
  </Form>
  <Stack direction="row" justify="end" gap="xs">
    <Button type="reset" form="settings">
      Cancel
    </Button>
    <Button type="submit" form="settings" variant="solid">
      Save
    </Button>
  </Stack>
</Stack>
```

Count any existing section gap and form margins toward the total. Keep dialog
actions in the dialog footer.
