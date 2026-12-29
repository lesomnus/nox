# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Added

- **Values for some widths change in place** — **Style sheet** shows the rules inside `@media` under a heading such as "Up to 640px" or "From 768px up", and their values can be edited, in a CSS Module and in plain CSS. If the frame is too wide or too narrow for a rule, its fields say so, and **Show at 800px** changes the width of the frame. A second click returns. Studio makes no new rules for a width. Rules inside `@container`, `@layer` or `@supports`, for `:hover` and nested ones stay locked, and so does a class that two rules for the same query set.
- The line at a field, such as "Also 32px from 768px up, by .card", leads to that rule.
- Agents can `set` and `unset` declarations inside `@media` too. `studio_read` lists such a rule with its query as `condition`.
