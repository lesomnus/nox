# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Examples for Edit component

- **`componentExamples` in the setup** has example props for a component that is open by itself, by file and name, such as `"src/links.tsx#NameLink"`. They can hold React elements and callbacks, which a component loses when Studio is loaded again: an avatar then shows as an avatar, and not as a box with the name of the prop. What the selected use still has wins over them, and so does a preview state. See [Examples for Edit component](../studio.md#examples-for-edit-component).
- A default export without a name gets its `screens[…].props` in **Edit component**, which placeholders hid before.
- The examples of the setup are there from the first render after a reload.
