# FilterBar

What narrows a list, above the list. Where there is room the filters are in one row. On a
phone they go behind one button that says how many are set.

```tsx
<FilterBar
  active={[state, place].filter(Boolean).length}
  search={
    <FormField label="Search">
      <input type="search" value={text} onChange={write} />
    </FormField>
  }
>
  <FormField label="State">
    <select value={state} onChange={choose}>
      …
    </select>
  </FormField>
  <DateField label="Since" value={since} onValueChange={setSince} />
</FilterBar>
```

- `search` is always there. Everything else is a child.
- `actions` are buttons that are always there, such as one that reads the list again. On a
  phone they share the line with the button for the filters. Put the only action of a list
  without a search here, so that the button is not alone in its line.
- `active` is the number on the button. Count what differs from the list without filters,
  because nobody sees the filters behind the button.
- `collapseAt` is the width of the bar, 560px by default, and not the one of the window.
- `label` is the text of the button, "Filters" by default, which goes through `translate`
  of the [`UIProvider`](../README.md#translation).

The fields share the row and break into a second one before they get too narrow. A child
with its own width keeps it. The fields stay in the document while they are hidden, so a
value is not lost, and a form still sends it.
