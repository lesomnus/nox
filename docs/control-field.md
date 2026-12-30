# SwitchField and CheckboxField

A switch or a checkbox with a label that everybody sees. A press anywhere on the row
changes it.

```tsx
<SwitchField
  label="Security alerts"
  description="When somebody signs in on a new device."
  checked={alerts}
  onChange={setAlerts}
/>
<CheckboxField name="terms" required label="I agree to the terms" />
```

| Use             | For                                                                       | Control      |
| --------------- | ------------------------------------------------------------------------- | ------------ |
| `SwitchField`   | One setting that is on or off, usually applied at once                    | At the end   |
| `CheckboxField` | Consent, or one of several to choose. A form sends its `name` and `value` | At the start |

`label` names the control and `description` describes it for screen readers, so neither
needs an `id`. A label can have a link in it, which does not change the checkbox.

- `SwitchField` takes `checked`, `onChange`, `pending`, `variant` and `disabled` of
  [`Switch`](switch.md). It adds nothing to `FormData`.
- `CheckboxField` takes `checked` or `defaultChecked`, `onChange`, `indeterminate`,
  `required`, `disabled`, `name`, `value` and `form` of `Checkbox`.
- `ref`, `className` and other attributes belong to the row, which is a `label` element.
  `controlRef` is the control in it.

The text of a `SwitchField` starts where the label of a [`FormField`](form.md) does, so
both can be in one column. `Checkbox` alone shows no text. Use `CheckboxField` for a box with a text beside it, whose
`label` is what the checkbox is called. For a title above the box, put a `Checkbox` alone
into a [`FormField`](form.md): its `label` names the box, and a click on it changes it.
Only a box whose meaning is clear from its place, such as in a table row, needs an
`aria-label`.

Rows have no lines between them. Use `gap`, or a `Divider`.
Several checkboxes about one question need a `role="group"` with a name around them.
