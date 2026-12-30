# Code and Source API

The engine edits TSX in three ways. All of them share one scope, one batch and one result.

| API    | Commands                             | Use                                                                    |
| ------ | ------------------------------------ | ---------------------------------------------------------------------- |
| Design | Every `Command` of the catalog       | Catalog properties, presets and structure. See `src/model.rs`.         |
| Code   | The commands below                   | Functions, state, imports, and JSX with expressions, found in the AST  |
| Source | `replace_range`, a Code command also | Replaces the exact bytes of a range that the engine issued to the task |

**These checks do not make code safe to run.** They prove where an edit is, not what it does. A handler inside the scope can still call `fetch`, delete data, build code from a string, or reassign a variable that another component reads. Permission to edit and permission to execute are separate. The server decides whether changed code may run, for example in a preview, and must not treat an accepted edit as trusted code. Nothing in this crate executes, builds or resolves code.

## Functions

```rust
outline(source, file) -> Outline
edit_batch(source, file, &scope, &[EditCommand]) -> Result<Edited, BatchError>
edit_code(source, file, &scope, &CodeCommand) -> Result<Edited, CodeError>
ranges(source, &scope) -> Result<Vec<RangeHandle>, CodeError>
replace(source, file, &scope, &handle, text) -> Result<Edited, CodeError>
```

`Engine` has the same methods, except `outline`, for a catalog chosen at runtime. `file` is only copied into the result. All functions are pure and none of them touches a disk.

`edit_batch` applies all commands or none. `BatchError` has the `index` of the command that failed. `EditCommand` is a design `Command` or a `CodeCommand`; the `type` tells them apart, so one JSON list can mix them.

`CodeCommand` is an enum of its own rather than more variants of `Action`. Design commands never contain code, and code that accepts a `Command` today should not start to accept expressions unnoticed.

## Outline

```json
{
  "file": "profile.tsx",
  "revision": "…",
  "symbols": [
    {
      "name": "import:react",
      "kind": "import",
      "range": { "start": 0, "end": 33 },
      "imports": [
        { "module": "react", "name": "useState", "local": "useState" }
      ]
    },
    {
      "name": "ProfileCard",
      "kind": "component",
      "range": { "start": 35, "end": 310 },
      "children": [
        {
          "name": "ProfileCard.following",
          "kind": "state",
          "range": { "start": 73, "end": 123 },
          "bindings": ["following", "setFollowing"]
        }
      ]
    }
  ]
}
```

- **Kinds** are `component`, `function`, `class`, `constant`, `variable`, `type`, `import`, `export` and `statement`. Inside a function there are also `state` (`useState`, `useReducer`), `hook`, `handler` (a function, also in `useCallback`) and `jsx` (a returned expression with JSX).
- **Names** of parts start with the name of their owner: `ProfileCard.toggleFollow`, `ProfileCard.jsx`, `ProfileCard.useEffect`. Names that would be equal get `#1`, `#2` and so on, and the plain name then fails with `ambiguous_symbol`. Any name a declaration binds finds it, so `ProfileCard.setFollowing` is the same symbol as `ProfileCard.following`. A default export without a name is `default`.
- **Functions** inside `memo`, `forwardRef`, `observer`, `useCallback`, `useEffectEvent` and `with…` calls count as the function of the declaration.
- **Ranges** are byte offsets into UTF-8. JavaScript strings count UTF-16 units, so convert them or slice a `Buffer`.
- A file with a syntax error has no symbols.

## Scope

```json
{
  "targets": [{ "component": "ProfileCard" }],
  "allow": { "jsx": true, "logic": true },
  "imports": ["react", "@lesomnus/nox"]
}
```

A missing field allows nothing. Unknown fields are errors.

| Target                                       | Allows changes in                                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| `"file"`                                     | Every top-level declaration                                                   |
| `{ "component": "ProfileCard" }`             | This top-level declaration and everything inside it                           |
| `{ "function": "save" }`                     | This top-level function                                                       |
| `{ "function": "ProfileCard.toggleFollow" }` | This handler. It must exist; adding one takes the component as a target.      |
| `{ "jsx": "ProfileCard" }`                   | JSX of this component. The code around it has to stay the same byte for byte. |

A target says where, `allow` says what:

- `jsx` covers elements, attributes, children and **every expression inside JSX**, including an inline `onClick={() => …}`.
- `logic` covers the rest of a declaration. A handler that returns JSX needs both.
- `imports` lists modules by exact specifier; `"*"` stands for all. It is independent of targets. It also covers `import()`, `require()`, `import.meta.glob()`, re-exports and `import("…").Type`, wherever they appear. A module chosen by an expression, and `require` in any form but a call with a literal, needs `"*"`.

A design `insert` may import its component from the catalog's module without `imports`, since the engine writes that import itself. All design commands need `allow.jsx`.

To change some classes of an element, use the design command `class` with `add` and `remove`, not `set_attribute` with the whole list. It keeps the classes that somebody else changed since. `set_attribute` is for a `className` that is an expression, which `class` refuses.

## Commands

Every command may have a `revision`, which has to be the one of the source before the batch. Node IDs come from `inspect` and refer to that source as well, even after an earlier command moved the node. Symbols are looked up by name after the commands so far, so a later command can use what an earlier one added.

`code` is parsed alone first and has to be exactly one node of the expected kind. White space around it is dropped. Code written from column 0 gets the indentation and line breaks of its new place, except in template literals; code whose lines already have the indentation stays as it is. Everything else in the file stays the same byte for byte. The elements that a command writes, and those it changes or whose lines depend on them, are laid out as Prettier would with the settings of the file, if the file was laid out like that before. So are the imports. An expression or a statement with its own line breaks keeps those: the engine does not print code that it does not know.

| `type`                | Fields                                                     | Effect                                                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replace_declaration` | `symbol`, `code`                                           | Replaces a declaration with one that has the same names and nature: function, class, type or value. `export` stays and is not part of `code`.                                                                                                                                                               |
| `replace_body`        | `symbol`, `code`                                           | Replaces the body of a function. `code` is a block with its braces. It may be an expression if the function is an arrow function that has one now.                                                                                                                                                          |
| `add_function`        | `component`?, `code`, `after`?                             | Adds a function declaration, or a `const` with a function.                                                                                                                                                                                                                                                  |
| `add_state`           | `component`, `name`, `setter`?, `valueType`?, `init`?      | Adds `const [name, setter] = useState<valueType>(init)` after the other states and after what `init` uses. `useState` must be imported, by any name.                                                                                                                                                        |
| `add_const`           | `component`?, `code`, `after`?                             | Adds one `const` that is not a function.                                                                                                                                                                                                                                                                    |
| `remove_declaration`  | `symbol`                                                   | Removes a state, constant or handler that nothing else in the component uses.                                                                                                                                                                                                                               |
| `add_import`          | `module`, `name`, `alias`?, `typeOnly`?                    | Extends an import of the module or adds one after the last. One of `react` goes to the top if the file begins with React, above a single package, and to its place among several in the order of their names. `name` can be `default` or `*`, which need an `alias`. Does nothing if the name is there.     |
| `remove_import`       | `module`, `name`, `alias`?                                 | Removes a name that nothing uses, and the declaration with its last name. That also ends the side effects of loading the module.                                                                                                                                                                            |
| `set_attribute`       | `id`, `name`, `code`                                       | Sets an attribute to an expression: `onClick={code}`.                                                                                                                                                                                                                                                       |
| `remove_attribute`    | `id`, `name`                                               | Removes an attribute, if the element has it.                                                                                                                                                                                                                                                                |
| `connect_state`       | `id`, `name`, `init`?, `value`, `event`, `sets`?, `reads`? | Adds a state to the component around an element, and binds the attributes `value` and `event` to it. See below.                                                                                                                                                                                             |
| `rename_state`        | `id`, `value`, `name`                                      | Renames the state that the attribute `value` shows, and its setter. See below.                                                                                                                                                                                                                              |
| `connect_event`       | `id`, `event`, `state`?, `to`?, `href`?                    | Makes an event change a state, or go to an address. Without `state` and `href` it does nothing any more. See below.                                                                                                                                                                                         |
| `insert_jsx`          | `id`, `index`?, `code`                                     | Adds one element, or several next to each other, to the children of a node. `index` counts the children that are not blank text. The end is the default. `<Stack />` opens up for its first child.                                                                                                          |
| `wrap_text`           | `id`, `name`, `start`?, `end`?, `code`                     | Puts `code`, one element without children such as `<a href="#"></a>`, around a text: `name` is `content`, or `content.0` and so on for one among elements. `start` and `end` count its characters, without those the whole text is meant. Code without elements, such as `{name}`, only goes in as a whole. |
| `replace_range`       | `range`, `code`                                            | The Source API, described below.                                                                                                                                                                                                                                                                            |
| `replace_sheet`       | `code`                                                     | Gives a style sheet another text without a syntax error, as the only command. For a person who takes back one rule of a draft; a task of an agent may not send it.                                                                                                                                          |

`add_function` and `add_const` go before the last `return`, or before the first one if they call a hook. `after` names a part of the component without its owner, such as `"label"`. A hook after a possible return is refused.

Without `component`, both add a declaration to the top level of the file: after the declaration `after`, or else after the imports. That needs the target `file` and `allow.logic`, and `allow.jsx` if the new code has JSX. A hook, and a name that the top level has, are refused.

### Connecting elements

`connect_state` and `connect_event` stand for several of the other commands, so that nobody has to know the component or its names. Studio writes them for the interactions that a designer picks, on a Button of Nox, on a `<button>` or `<a>`, and on a component of the app with a function for its clicks. No command of the Code API has a twin in the TypeScript engine (`apps/studio/src/source`), because no page edits code by itself: every edit goes through the edit server, and without the server nothing can be edited. That engine is there to check the design commands of this one.

- `connect_state` imports `useState` if the file cannot call it yet, adds the state `name` with `init`, and sets `value={name}` and `event={setName}`. With `sets`, the event is `() => setName(sets)`, such as `false` for the `onClose` of a dialog. With `reads`, it is `(event) => setName(event.reads)`, such as `currentTarget.value` for the `onChange` of a text field. Without `init`, `name` is a state that the component has already, which several elements then share.
- An element that `connect_state` connected before can get another state in the same way. The one it had goes away if nothing else uses it.
- `rename_state` renames `[open, setOpen]` to `[name, setName]` everywhere in the component. It does nothing if the state has names that `connect_state` would not give it, if a new name is in the file already, or if an old one has another meaning in the component as well.
- `connect_event` sets the event to `() => setState(true)`, `() => setState(false)` or `() => setState((value) => !value)`, for `to: "on"`, `"off"` and `"toggle"`. With `href` it is `() => window.location.assign(href)`. That has to be a path, or start with `http:`, `https:`, `mailto:` or `tel:`.
- Connecting only replaces what does nothing, which is a missing or fixed value and an event without a handler or with an empty one, and what the same command wrote itself. Anything else is `unsupported_target`.
- The element has to be in the markup of a function component with a body in braces. One in a list, in a callback or in a class is `unsupported_target`, because one state would not do or cannot be added.

A follow button as one batch:

```json
[
  { "type": "add_import", "module": "react", "name": "useState" },
  { "type": "add_import", "module": "@lesomnus/nox", "name": "Button" },
  {
    "type": "add_state",
    "component": "ProfileCard",
    "name": "following",
    "init": "false"
  },
  {
    "type": "add_function",
    "component": "ProfileCard",
    "code": "const toggleFollow = () => {\n  setFollowing((value) => !value);\n};"
  },
  {
    "type": "insert_jsx",
    "id": "n0",
    "code": "<Button onClick={toggleFollow}>\n  {following ? \"Following\" : \"Follow\"}\n</Button>"
  }
]
```

There is no command that adds or removes a top-level declaration, removes an attribute or an element, or edits a class method. Replace the surrounding symbol or range instead.

## Source API

`ranges` lists what the scope lets a task replace:

```json
{
  "id": "0f3a….91c2…",
  "revision": "…",
  "kind": "body",
  "symbol": "ProfileCard.toggleFollow",
  "range": { "start": 210, "end": 254 }
}
```

| `kind`        | Range                                                       | Replacement                                                     |
| ------------- | ----------------------------------------------------------- | --------------------------------------------------------------- |
| `declaration` | A top-level declaration without `export`                    | The same as `replace_declaration`                               |
| `statement`   | A declaration or hook call inside a component               | The same as `replace_declaration`                               |
| `body`        | A function body                                             | The same as `replace_body`                                      |
| `jsx`         | A returned expression with JSX, without parentheses         | One element or fragment. An expression if it was not one alone. |
| `element`     | One Nox element, named by `node`; `symbol` is its component | One element                                                     |
| `import`      | An import declaration                                       | One import declaration                                          |

The text replaces the range literally, without new indentation, unless it is an element, which is laid out like that of any other command. `{ "type": "replace_range", "range": "<id>", "code": "…" }` does the same in a batch.

An ID depends on the revision, the range, its kind and its symbol. The engine keeps no list of them. It issues the ranges of the source again for the scope of the edit and accepts an ID only if it is among them. An ID is therefore not a secret or a permission, and one from a wider scope is worthless in a narrow one. In a batch, handles refer to the source before the batch. They follow earlier commands elsewhere in the file and become stale once a command changes the range itself.

## Checks after every command

Every command makes one change to the text. The engine then parses the whole result and compares it with the version before, without regard to what the command was meant to do:

1. The result has no syntax error (`invalid_result`).
2. The bytes outside the change are the same. So is every syntax node, comment and JSX text outside of it, and nodes around the change grew by exactly its size (`boundary_escape`). This catches code that is valid alone but joins its surroundings, for example without a semicolon.
3. The top-level declarations are the same, in the same order, with the same names and exports (`boundary_escape`).
4. Every changed declaration is in the scope (`out_of_scope`), and so is the kind of change (`operation_denied`).
5. Every changed import is allowed (`import_denied`). A new import does not take over a name that code outside of the scope uses (`name_conflict`), and a removed one is not used any more (`still_referenced`).
6. No block declares a name twice (`name_conflict`).
7. No component is declared inside another one, where React would make it anew on every render (`nested_component`). One that is there already can stay.
8. No component of the catalog gets an attribute that it does not take (`unknown_attribute`). It takes its `fields`, `slots`, `bindings`, `events` and `omitted`, the `attributes` of the catalog, and names with a hyphen. One that is there already can stay, and a catalog without `attributes` allows all.
9. JSX names no component that the file neither declares nor imports (`unknown_component`). This is about the file after the whole batch, so a later command can still add it. A component of the catalog is imported by the engine, which needs no permission for imports, like a design command.
10. The code does not nest so deeply that reading it could exhaust the stack (`too_complex`). `code` is limited to 64 KiB.

Design commands skip check 2, because the engine writes their text itself.

The engine checks no types, and of the names only those of components. The rest needs the project, so run `tsc` for it.

## Result

```json
{
  "source": "…",
  "nodes": [{ "from": "n0", "to": "n0" }],
  "summary": {
    "file": "profile.tsx",
    "symbolsChanged": [
      { "name": "ProfileCard.following", "change": "added" },
      { "name": "ProfileCard.jsx", "change": "modified" }
    ],
    "importsAdded": [
      { "module": "react", "name": "useState", "local": "useState" }
    ],
    "importsRemoved": [],
    "jsxNodesChanged": 1,
    "bytesChanged": 233
  }
}
```

The summary compares the source before the batch with the one after it, so it holds whatever the commands claimed.

- `symbolsChanged` has the smallest symbols that differ, with `added`, `removed` or `modified`. A component is listed itself only if it changed outside of its parts.
- `importsAdded` and `importsRemoved` have an entry per name, with `typeOnly` if it is a type. Other ways of loading a module have their own `name`: `import()`, `require()`, `import.meta.glob()`, `(re-export)` or `(side effect)`. `module` is empty if it is not a literal.
- `jsxNodesChanged` counts elements that were added, removed or changed themselves. Elements that only moved count as one.
- `bytesChanged` sums the bytes removed and inserted by each command.

Import attributes (`with { … }`) need the permission for the module, but show up only in `bytesChanged`.

IDs in `nodes` are those of all layers: `n…` of Nox, `h…` of HTML and `x…` of other components.

## Error codes

| Code                 | Meaning                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `syntax`             | The source has a syntax error already                                                            |
| `stale_revision`     | The `revision` of a command is not the one of the source                                         |
| `unknown_node`       | No node has this ID                                                                              |
| `stale_node`         | An earlier command of the batch replaced this node                                               |
| `invalid_snippet`    | `code` is not exactly one node of the expected kind                                              |
| `invalid_result`     | The file would have a syntax error                                                               |
| `boundary_escape`    | The edit would change how the code around it is read                                             |
| `out_of_scope`       | No target of the scope covers the change                                                         |
| `operation_denied`   | The scope does not allow JSX or logic to change                                                  |
| `import_denied`      | The scope does not allow this module                                                             |
| `unknown_symbol`     | No symbol has this name                                                                          |
| `ambiguous_symbol`   | More than one symbol or attribute has this name                                                  |
| `unsupported_target` | The symbol cannot be edited this way; the message says why                                       |
| `still_referenced`   | The name to remove is still used                                                                 |
| `name_conflict`      | The name means something else already                                                            |
| `invalid_name`       | Not a valid identifier, attribute name or module specifier                                       |
| `invalid_index`      | There are fewer children                                                                         |
| `missing_import`     | `useState` is not imported                                                                       |
| `nested_component`   | A component would be declared inside another one                                                 |
| `unknown_component`  | JSX names something that nothing in the file declares or imports. The message tells what is near |
| `unknown_attribute`  | A component of the catalog does not take an attribute. The message tells what it takes           |
| `stale_range`        | The handle is from another revision, or an earlier command changed the range                     |
| `unknown_range`      | The handle is from this revision, but not issued for this scope                                  |
| `too_complex`        | `code` is too long or nested too deeply                                                          |

Design commands in a batch keep the codes of `EditError`.

## Tests

`apps/studio/fixtures/engine/code/cases.json` has the cases with their exact output and summary, including attempts to escape a scope. `tests/code.rs` runs them and also checks random replacements and random hostile code. `layout.json` next to it has random screens with one command each, whose outputs Prettier leaves as they are. `src/source/code-layout.test.ts` checks that and says how to make others.
