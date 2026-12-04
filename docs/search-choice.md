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

Use `useRecentChoices(historyKey)` and pass its return value as `history` if
the caller needs to resolve recent IDs before supplying options.
