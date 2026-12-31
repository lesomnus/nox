# Number, date and file fields

Each is a [`FormField`](form.md) with its input: it has the label, takes `hint`,
`error`, `required`, `dirty`, `fullWidth` and the sizing properties, and connects them
with the input.

```tsx
<NumberField label="Quantity" min={1} stepper value={quantity} onValueChange={setQuantity} />
<DateField label="Bought on" value={day} onValueChange={setDay} />
<TimeField label="From" step={1800} value={from} onValueChange={setFrom} />
<DateTimeField label="Start" hint="Now, if it is empty" value={at} onValueChange={setAt} />
<FileField label="Receipt" accept="image/*,.pdf" onFilesChange={([file]) => setFile(file)} />
```

`onValueChange` gets the value alone and `onChange` the event. With `defaultValue` and
`name` a form can do without both. `controlRef` is the input, and the other attributes,
such as `className` and `data-*`, go to the field.

## NumberField

The value is a text with a point, such as `"1.5"`, whatever language the browser writes
the number in. It is empty while there is no number, which `0` could not tell apart. Use
`Number(value)` when you send it.

- `min`, `max` and `step` limit the value, and the form checks them. The step is 1, so
  set `step={0.01}`, a text such as `step="0.01"` or `step="any"` for fractions.
- `unit` is behind the number, such as "kg", and a screen reader reads it.
- `stepper` adds two buttons, for small numbers on a touch screen. The arrow keys work
  without them.
- Scrolling over the field does not change it.

For a number in a known range where the exact one does not matter use a `Slider`.

## DateField, TimeField and DateTimeField

These are the inputs of the browser with its own calendar, in the look of the other
fields. The value is `"2026-03-09"`, `"14:30"` or `"2026-03-09T14:30"`, and empty until
it is complete. How it looks in the field, such as `03/09/2026, 02:30 PM`, is up to the
browser and **its** language, not to the `locale` of the `UIProvider` or to `lang`, and
nothing can change that. Do not expect it to look like the same moment in a `DateTime`
elsewhere on the page. Where that matters use a [`DatePicker`](date-picker.md). A `DateTimeField`
has no time zone: the app decides which one is meant.

**An app in one language**, such as Korean: Chromium writes `2026. 03. 09.` only if the
browser itself runs in Korean. `lang="ko"` on the page does not do it. A browser in English
shows `mm/dd/yyyy`, and so does a test runner: the `locale` of Playwright changes nothing
here, but on Linux its browser starts in Korean with
`launchOptions: { env: { ...process.env, LANGUAGE: "ko" } }`. If everybody has to see the
same, use a `DatePicker`, which follows the `locale` of the `UIProvider`.

`min` and `max` are written like the value. `step` is in seconds, such as `1800` for
half an hour.

Use [`DatePicker`](date-picker.md) for a range, several days, days that are not free, or
a look that is the same in every browser.

## FileField

A button and the names of the files. A press anywhere opens the dialog of the browser,
and files can be dropped on it.

- `accept`, `capture`, `multiple`, `name` and `required` are those of the input. A
  dropped file has to fit `accept` too, and otherwise the field says so. The app still
  has to check what it gets.
- `onFilesChange` gets an array. It is empty after somebody takes the files back.
- `files` shows what the app has chosen instead. `files={[]}` clears the field, such as
  after an upload.
- `dropArea` makes it larger, with a dashed line and "or drop it here".
- `chooseLabel` replaces the text of the button.

A [`FileChip`](file-chip.md) shows a file that is there already.
