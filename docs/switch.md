# Switch

`label` is the accessible name and is not visible. Show the text beside the
switch as well. The app owns the value.
Switch is a button and adds nothing to `FormData`.

```tsx
<Stack direction="row" align="center" gap="md">
  <Text width="fill">Security alerts</Text>
  <Switch label="Security alerts" checked={alerts} onChange={setAlerts} />
</Stack>
```

[A form page](primitives.md#a-form-page) shows it with other fields.

## Transitions

The default switch is 40×22px. Set `variant="compact"` for a 28×16px rail that
fits alongside 14px body text. Its 12px handle has 2px clearance from the rail;
pointer, keyboard, disabled and pending behavior is shared with the default size.
See **Components/Switch/Compact** and **Sizes** to compare them.

Keep `checked` at the confirmed value and set `pending` while applying its
opposite. The handle rests in the middle and repeat activation is blocked.
Update `checked` on success, then clear `pending`. Clear only `pending` on
failure to return to the confirmed state.

Switch composes the standalone [InkSparkle effect](ink-sparkle.md), repeating a
burst every **2000ms**, slower than the effect's native 617ms duration. Its center
is fixed **8px outside** the departure edge: `[-8, 11]` when turning on and
`[48, 11]` when turning off in the 40×22px rail. The center stays outside rather
than migrating into the slot. Click position does not change the center.
The compact rail uses `[-8, 8]` / `[36, 8]` and centers the pending handle in its
shorter travel range.

The rail clips the effect, and the opaque handle stays above it. Ink is white
at 0.2 alpha when turning on and black at 0.5 alpha when turning off. Flutter's white
sparkles are retained in both cases. Reduced motion shows a static sample.
Without WebGL2, the pending state remains accessible and functional.

See **Components/Switch/PendingTransitions** to compare both directions and
**AsyncTransition** for the controlled pending lifecycle. Use the public
`InkSparkle` component directly to choose duration, origin, center motion and
single-burst or looping playback elsewhere.
