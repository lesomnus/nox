# SettingSection

One subject of a settings page or a long form: what it is about, and beside it a card
with its fields.

```tsx
<Stack gap="2xl">
  <SettingSection title="Contact" description="How we reach you.">
    <FormField label="Email" hint="Used to sign in.">
      <input type="email" name="email" />
    </FormField>
    <SwitchField label="Product news" checked={news} onChange={setNews} />
  </SettingSection>
  <SettingSection title="Team">…</SettingSection>
</Stack>
```

It is a `role="group"` with the name of its `title`, and `description` describes it, so a
screen reader says both on the way into the fields. `titleAs` is the level of the
heading, `h2` by default. `aria-label` or `aria-labelledby` gives it another name.

The card takes two thirds of the width and goes below the title when the section is
`collapseAt` pixels wide or narrower, 640 by default. The fields are 12px apart.

- Put several into a `Stack` with `gap="2xl"`. All cards start on the same line then.
- The description is 13px, or what `--ui-section-description-font-size` says.
- It has no form in it. Put a `<form>` around the sections, or one inside a section that
  is saved on its own.
- For actions that destroy something, put a [DangerZone](danger-zone.md) after them.
- For surfaces that belong together, without a text beside them, see
  [Sections](section-layout.md).
