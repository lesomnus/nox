# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Values for some widths change in place** — **Style sheet** shows the rules inside `@media` under a heading such as "Up to 640px" or "From 768px up", and their values can be edited, in a CSS Module and in plain CSS. If the frame is too wide or too narrow for a rule, its fields say so, and **Show at 800px** changes the width of the frame. A second click returns. Studio makes no new rules for a width. Rules inside `@container`, `@layer` or `@supports`, for `:hover` and nested ones stay locked, and so does a class that two rules for the same query set.
- The line at a field, such as "Also 32px from 768px up, by .card", leads to that rule.
- **Both sides of a width** — The menu at a value that wins over a rule for some widths now has both: "Only above 640px" and "Only up to 640px". The second writes the value into the rule, or into a class such as `md:p-8` if the project has the setting for Tailwind.
- Agents can `set` and `unset` declarations inside `@media` too. `studio_read` lists such a rule with its query as `condition`.

## Changed

- A breakpoint of a Stack or a Grid says whose width it is about, "Below 750px of this Stack's own width (now 640px)", and warns if it always applies because the element never gets as wide.
- **+** in a breakpoint has **Padding…**, which says why a breakpoint cannot change it, and leads to a rule for a width in the style sheet or to the assistant.

## Fixed

- **Direction** of a Stack says which breakpoint wins over it, as **Gap** and **Align** do.
- **Grid template columns** shows in grey how many columns a class gives, where it said None.
