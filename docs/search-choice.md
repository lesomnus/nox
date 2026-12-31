# SearchChoice

Use a searchable form field when the options share a recognizable label, alias,
or identifier. An empty search shows up to five recently selected options,
newest first. Only values present in the supplied options appear in the history.

```tsx
import { SearchChoice } from "@lesomnus/nox";

<SearchChoice
  label="Member"
  placeholder="Select a member"
  historyKey={`app.members.${workspaceId}`}
  value={memberId}
  onChange={setMemberId}
  options={members.map(({ id, name, alias }) => ({
    value: id,
    label: name || alias,
    searchText: `${alias} ${id}`,
  }))}
  required
/>;
```

`searchText` adds searchable text to the option label and description. History
stores only option values. Use a key scoped to the account or workspace when
its options depend on that scope.

For server-backed searches, pass known recent and selected entries as
`options`. Pass current results and a query callback as
`search={{ results, onQueryChange }}`. An empty query indicates that the recent
choices should be shown. Supply results for the current query as they arrive.
Set `loading` while a request is pending to show a spinner at the right end
of the search field. Set `unavailable` to show a failure in the results area.

If a server needs some letters before it searches, set `search.hint` until there are
enough. The menu says that instead of "No matches":

```tsx
<SearchChoice
  label="Asset"
  hint="Type a name or a tag"
  search={{
    results,
    onQueryChange: setQuery,
    hint: query.length < 2 ? "Type at least 2 letters." : undefined,
  }}
  {...field}
/>
```

`hint` and `error` of SearchChoice itself are below the field, as in a
[`FormField`](form.md).

Use `useRecentChoices(historyKey)` and pass its return value as `history` if
the caller needs to resolve recent IDs before supplying options.

## SearchChoiceDialog

Use a fixed-height search surface when choosing a result completes the action.
The input takes focus on open. An empty query shows the five most recently
chosen values that are still in the catalog. Search matches label, description,
value and searchText. Arrow keys skip disabled results. Enter chooses the
highlighted result or the first enabled result. Escape dismisses the dialog.

```tsx
<SearchChoiceDialog
  title="Add member"
  label="Member"
  open={open}
  onClose={() => setOpen(false)}
  historyKey={`members.${workspaceId}`}
  options={people}
  onChoose={(person) => addMember(person.value)}
/>
```

Resolve the selection promise after the write succeeds. A rejection keeps the
dialog open without changing history. Use onError for custom error feedback.
Only values are persisted. Scope the history key to the viewer and workspace,
or omit it for in-memory history.

For remote data pass a shared useRecentChoices result as history, resolve its
IDs into options, and pass search with query, onQueryChange and results for
the current query. Clear the controlled query in onClosed. An empty-string
option stays available below recent values without entering history.

SearchChoiceList provides just the picker when the host needs to mount queries
inside an existing frameless Dialog. In that case the host owns focus and closing.
