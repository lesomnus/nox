# Component index

Every component of Nox, by what you need. Look here before you build something. If
a line fits, use that component. If none fits, take the nearest one or arrange
[primitives](primitives.md) inline, and tell the person what Nox did not have.

Everything is imported from `@lesomnus/nox`, except where a line names another
entry. The props of a component, with comments, are in the `.d.ts` that
`dist/index.d.ts` names for it, such as `dist/components/avatar/avatar.d.ts`.
`dist/catalog.json` is data for editors. It has no descriptions and only a part of
the components, so do not choose from it.

## Arrange a page

| You need                                                | Use                         | Guide                                          |
| ------------------------------------------------------- | --------------------------- | ---------------------------------------------- |
| Children in a row or a column                           | `Stack`                     | [Primitives](primitives.md#stack)              |
| Columns, cards of equal width                           | `Grid`, `GridItem`          | [Primitives](primitives.md#grid)               |
| One region with padding, a background or a size         | `Box`                       | [Primitives](primitives.md#sizing)             |
| A centered page with a maximum width                    | `Container`                 | [Primitives](primitives.md#container)          |
| Something on top of something else                      | `Layer`, `LayerItem`        | [Primitives](primitives.md#layers-and-media)   |
| Free space between two groups                           | `Spacer`                    | [Primitives](primitives.md#divider-and-spacer) |
| A line                                                  | `Divider`                   | [Primitives](primitives.md#divider-and-spacer) |
| Any text, headings included                             | `Text`                      | [Primitives](primitives.md#text)               |
| A picture, an area with a fixed shape                   | `Image`, `AspectRatio`      | [Primitives](primitives.md#layers-and-media)   |
| An icon by name                                         | `Icon`                      | [Primitives](primitives.md#icon)               |
| A whole app of fixed height with a navigation beside it | `AppShell`                  | [App layout](app-layout.md)                    |
| A page in it whose toolbar stays while the body scrolls | `DetailPage`                | [App layout](app-layout.md)                    |
| A page in it that is one table                          | `ListPage`                  | [App layout](app-layout.md)                    |
| The bar at the top with a title, a search and actions   | `PageToolbar`, `PageSearch` | [App layout](app-layout.md)                    |
| The title of a page with its description and actions    | `PageHeader`                | [PageHeader](page-header.md)                   |
| A part that scrolls on its own                          | `ScrollArea`                | [ScrollArea](scroll-area.md)                   |
| Two or more panes that a person resizes                 | `SplitLayout`               | [README](../README.md)                         |
| One pane that a person resizes                          | `ResizeHandle`              | [README](../README.md)                         |

## Surfaces

| You need                                              | Use                                                      | Guide                                    |
| ----------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------- |
| A card with a title, a close button or a footer       | `Card`, with `CardActions` in the footer                 | [Card](card.md)                          |
| More text or fields in place, behind a button         | `Disclosure`                                             | [Disclosure](disclosure.md)              |
| A plain card or panel                                 | `Stack` with `background="surface"`, `padding`, `radius` | [Primitives](primitives.md#a-card-grid)  |
| A card with a picture or a video                      | `MediaCard`                                              | [MediaCard](media-card.md)               |
| Actions that delete or archive something, on a page   | `DangerZone`, `DangerZoneRow`                            | [DangerZone](danger-zone.md)             |
| A subject of a settings page beside a card of fields  | `SettingSection`                                         | [SettingSection](setting-section.md)     |
| Titled sections of settings or details, in one column | `SectionLayout`, `SectionGroup`, `Section`               | [Sections](section-layout.md)            |
| The title of a section with its actions               | `SectionHeading`                                         | [Sections](section-layout.md)            |
| Sections side by side that stack when narrow          | `SectionGroup columns`, `SectionColumn`                  | [Sections](section-layout.md)            |
| A section of fixed height that scrolls                | `SectionScrollArea`                                      | [Sections](section-layout.md)            |
| A side panel with a title and a list                  | `NavigationPanel`                                        | [Record details](resource-components.md) |
| One entry of such a list                              | `PanelItem`, or `PanelItemAnchor` for a link             | [Record details](resource-components.md) |
| Content that opens under a surface                    | `RevealPanel`                                            | [README](../README.md)                   |
| Notices that queue up in a corner                     | `CardStack`                                              | [CardStack](card-stack.md)               |
| The same without its margins and fill                 | `Card`. `FloatingCard` is its inner part                 | [Card](card.md)                          |

To arrange the parts of a navigation panel yourself: `NavigationPanelRoot`
`NavigationPanelHeader` `NavigationPanelTitle` `NavigationPanelActions`
`NavigationPanelBody` `NavigationPanelScrollBody` `NavigationPanelFooter`. See
[Composition](component-composition.md).

## Buttons and links

| You need                                                   | Use                                                     | Guide                                       |
| ---------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------- |
| A button                                                   | `Button`. Write `type="submit"` on the one that submits | [Variants](button-variants.md)              |
| The main action                                            | `Button variant="solid"`                                | [Variants](button-variants.md)              |
| A button that is busy                                      | `Button loading`, or return a promise from `onClick`    | [Loading](button-loading.md)                |
| The main action in the color of the brand                  | `Button variant="solid"` with the tokens in the guide   | [Accent](theme.md#accent)                   |
| A button that asks again before it acts                    | `ConfirmButton`: the second press confirms              | [Variants](button-variants.md)              |
| A button that stays pressed                                | `ToggleButton`                                          | [Variants](button-variants.md)              |
| A smaller button, beside a heading or in a row             | `Button size="compact"`                                 | [Variants](button-variants.md)              |
| A larger button, for a finger                              | `Button size="large"`. Inputs are as high already       | [Variants](button-variants.md)              |
| A button that is a link                                    | `ButtonAnchor`                                          | [ButtonAnchor](button-anchor.md)            |
| A link in text (`variant="text"`) or in a table            | `LinkButton`                                            | [LinkButton](link-button.md)                |
| A link to a record, with a second line and an arrow        | `ResourceLink`                                          | [App layout](app-layout.md)                 |
| A button that copies                                       | `CopyButton`                                            | [Record details](resource-components.md)    |
| An outline that moves, for something in progress           | `BorderTrailButton`                                     | [BorderTrailButton](border-trail-button.md) |
| Commands behind a "more" button                            | `ActionMenu`                                            | [Menus](menu-surface.md)                    |
| Buttons in one line, with a menu for those that do not fit | `Actions`                                               | [Actions](actions.md)                       |

`ButtonContent` is the inner part of a button, for a control of your own.

## Forms

| You need                                            | Use                                                          | Guide                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| A labelled input, textarea or select                | `FormField` around the native element                        | [Form](form.md)                                                       |
| A form with fields in one or more columns           | `Form`                                                       | [Form](form.md)                                                       |
| On and off, one setting                             | `Switch`                                                     | [Switch](switch.md)                                                   |
| The same in a row with a label and a description    | `SwitchField`                                                | [SwitchField](control-field.md)                                       |
| Consent in a form, several of a few                 | `Checkbox`                                                   | [Record details](resource-components.md)                              |
| The same with a label that everybody sees           | `CheckboxField`                                              | [CheckboxField](control-field.md)                                     |
| One of a few, all visible                           | `Radio`, or `SegmentedControl` for two to five short options | [README](../README.md)                                                |
| One of several from a menu                          | `ValueMenu`. Its options are `{ value, label }`              | [Menus](menu-surface.md)                                              |
| The same with an icon or text in front              | `PrefixValueMenu`. `IconValueMenu` is its old name           | [Menus](menu-surface.md)                                              |
| Filters: one or several of a list, from a button    | `RadioMenu`, `CheckboxMenu`                                  | [Choice menus](choice-menus.md)                                       |
| One of many, with a search                          | `SearchChoice`                                               | [SearchChoice](search-choice.md)                                      |
| The same in a dialog                                | `SearchChoiceDialog`, `SearchChoiceList`                     | [SearchChoice](search-choice.md)                                      |
| A search field above a list                         | `PageSearch`, or `FormField` with `type="search"`            | [App layout](app-layout.md)                                           |
| A date, several dates or a range                    | `DatePicker`                                                 | [DatePicker](date-picker.md)                                          |
| One day, a time or both, in the look of the browser | `DateField`, `TimeField`, `DateTimeField`                    | [Input fields](input-fields.md#datefield-timefield-and-datetimefield) |
| A number to type, with a unit or steps              | `NumberField`                                                | [Input fields](input-fields.md#numberfield)                           |
| Files to send                                       | `FileField`                                                  | [Input fields](input-fields.md#filefield)                             |
| A calendar on the page                              | `Calendar`                                                   | [DatePicker](date-picker.md)                                          |
| A number on a rail                                  | `Slider`                                                     | [Composition](component-composition.md)                               |
| A color                                             | `ColorPicker`                                                | [ColorPicker](color-picker.md)                                        |
| A code of fixed length                              | `PinInput`                                                   | [PinInput](pin-input.md)                                              |
| Tags in a text field                                | `TagInput`                                                   | [README](../README.md)                                                |
| A value that is edited in place                     | `EditableValue`                                              | [Record details](resource-components.md)                              |
| A label with a help text behind an icon             | `FieldLabel`                                                 | [FieldLabel](field-label.md)                                          |
| A setting with its key, as in a settings file       | `SettingField`, `SettingSlider`                              | [Composition](component-composition.md)                               |

To arrange the parts of a slider yourself: `SliderRoot` `SliderControl`
`SliderValue` `SliderTicks` `SliderTick`. Of a color picker: `ColorPickerRoot`
`ColorPickerArea` `ColorPickerHue` `ColorPickerOpacity`. Of a calendar:
`CalendarRoot` `CalendarHeader` `CalendarPreviousMonth` `CalendarMonth`
`CalendarNextMonth` `CalendarGrid` `CalendarDetails` `CalendarStatus`
`CalendarFooter` `CalendarToday` `CalendarClear` `CalendarDone`. See
[Composition](component-composition.md).

## Dialogs, drawers and menus

| You need                                             | Use                                                                                        | Guide                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------ |
| A dialog, such as a question before a deletion       | `Dialog` with `DialogHeader` `DialogTitle` `DialogBody` `DialogDescription` `DialogFooter` | [Dialog](dialog.md)      |
| A panel that comes from an edge                      | `Drawer`, with a `Card fill` inside                                                        | [Drawer](drawer.md)      |
| A sheet from the bottom that covers the page         | `PageSheet`                                                                                | [Drawer](drawer.md)      |
| A hint or a small popup beside an element            | `Popover`                                                                                  | [Popover](popover.md)    |
| What a control means, for a pointer that rests on it | `Tooltip`                                                                                  | [Tooltip](tooltip.md)    |
| A menu with content of your own                      | `AnchoredMenu`, or `MenuSurface` without a behavior                                        | [Menus](menu-surface.md) |

Parts for these: `DialogTrigger` keeps the button above the backdrop of a dialog
beside it, `DialogSurface` and `DialogReveal` are the look and the motion. Rows of a
menu are `MenuItem` `MenuItemAnchor` `MenuItemLabel` `MenuIcon` `MenuGroupLabel`
`MenuDivider`, in a `MenuFrame` or a `MenuScrollArea`. `CheckboxIndicator` and
`RadioIndicator` draw a state in a row and are not controls.

## Data

| You need                                                    | Use                                                                                                                                              | Guide                                    |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| Records in columns, with loading, empty and failed states   | `ResourceTable`, and `ResourceTableStatus` at its end                                                                                            | [App layout](app-layout.md)              |
| Records in rows without columns, as links or to choose from | `List`, `ListItem`                                                                                                                               | [List](list.md)                          |
| A number with its name and how it changed, also as a link   | `Stat`, with `variant="tile"` for a surface                                                                                                      | [Stat](stat.md)                          |
| Several of them side by side, without a hole at the end     | `StatGroup`                                                                                                                                      | [Stat](stat.md#several-of-them)          |
| The state of a record in a word                             | `Badge`                                                                                                                                          | [Badge](badge.md)                        |
| How much of a known amount is used, such as storage         | `Meter`                                                                                                                                          | [Meter](meter.md)                        |
| Records in records, such as rooms in buildings              | `Tree`, `TreeItem`                                                                                                                               | [Tree](tree.md)                          |
| Amounts next to each other, such as records per type        | `BarList`                                                                                                                                        | [Meter](meter.md)                        |
| Any other table                                             | `Table` with `TableHeader` `TableBody` `TableFooter` `TableRow` `TableHead` `TableCell` `TableCaption`, in a `TableSection` or `TableScrollArea` | [Table](table.md)                        |
| A filter in the head of a column                            | `TableColumnFilter`, or `TableFilterButton` with `TableColumnFilterDialog`                                                                       | [Table](table.md)                        |
| Label and value pairs                                       | `DescriptionList`                                                                                                                                | [Record details](resource-components.md) |
| A person or a team as a circle                              | `Avatar`. Beside a visible name add `aria-hidden`                                                                                                | [Primitives](primitives.md#a-list-page)  |
| A small badge on an icon                                    | `BadgedIcon`                                                                                                                                     | [README](../README.md)                   |
| A date and time, "5 minutes ago"                            | `DateTime`, `RelativeTime`                                                                                                                       | [Record details](resource-components.md) |
| A duration, a running clock                                 | `DurationDisplay`, `ElapsedTime`                                                                                                                 | [README](../README.md)                   |
| A short number, such as 1.2K                                | `CompactNumber`                                                                                                                                  | [README](../README.md)                   |
| An id, a long path, a file                                  | `IdentifierValue`, `PathValue`, `FileChip`                                                                                                       | [README](../README.md)                   |
| A picture to zoom                                           | `ImageViewer`, with `ImageViewerViewport` and `ImageViewerControls`                                                                              | [ImageViewer](image-viewer.md)           |
| Activity per day, activity of one agent, a level            | `ActivityHeatmap`, `ActivityDots`, `LiquidGauge`                                                                                                 | [ActivityHeatmap](activity-heatmap.md)   |
| A sound level                                               | `AudioWaveform`                                                                                                                                  | Its types                                |
| Code or a difference between two texts                      | `SourceEditor`, `SourceDiff` from `@lesomnus/nox/editor`                                                                                         | [Contract](contract.md)                  |
| Terminals                                                   | `TerminalWorkbench` from `@lesomnus/nox/terminal`                                                                                                | [Contract](contract.md)                  |

To arrange the parts of a description list yourself: `DescriptionListRoot`
`DescriptionListRow` `DescriptionListTerm` `DescriptionListDetails`
`DescriptionListAnnotation`.

## Navigation, search and conversation

| You need                                       | Use                                                                                                                            | Guide                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| Tabs                                           | `Tabs`                                                                                                                         | [Tabs](tabs.md)                         |
| The way to the pages above this one            | `Breadcrumbs`, `Breadcrumb`                                                                                                    | [Breadcrumbs](breadcrumbs.md)           |
| One page of a list after another               | `Pagination`. To read on while scrolling use `onMore` of `ResourceTable`                                                       | [Pagination](pagination.md)             |
| Filters above a list                           | `FilterBar`                                                                                                                    | [FilterBar](filter-bar.md)              |
| Steps or pages that slide                      | `SlidingPages`, `SlidingPage`                                                                                                  | [SlidingPages](sliding-pages.md)        |
| A list and a detail that replace each other    | `ListDetailPages`                                                                                                              | [ListDetailPages](list-detail-pages.md) |
| A page that fades in                           | `PageTransition`                                                                                                               | [PageTransition](page-transition.md)    |
| Find in this document                          | `FindBar` with `FindBarIcon` `FindBarInput` `FindBarCounter` `FindBarControls` `FindBarOptions` `FindBarAction` `FindBarClose` | [FindBar](find-bar.md)                  |
| Results of a search in a list, "nothing found" | `FindBarResults`, `FindBarResult`, `FindBarMessage`                                                                            | [FindBar](find-bar.md)                  |
| Comments                                       | `Comment` with `CommentActions` `CommentReactions` `ReactionPicker` `CommentThread` `CommentDateDivider` `Mention`             | [Comments](comment.md)                  |
| A field to write a comment                     | `CommentComposer`, `CommentFormatToolbar`                                                                                      | [Comments](comment.md)                  |
| Suggestions in a grid beside a text field      | `SuggestionGrid`                                                                                                               | Its types                               |

## Feedback

| You need                                       | Use                                  | Guide                                   |
| ---------------------------------------------- | ------------------------------------ | --------------------------------------- |
| Placeholders while something loads             | `Skeleton`, in a `SkeletonGroup`     | [Skeleton](skeleton.md)                 |
| Something is on its way, with no shape         | `Spinner`                            | [Spinner](spinner.md)                   |
| How far something is                           | `Progress`                           | [Progress](progress.md)                 |
| An action that failed, with a retry            | `ActionError` with `useAsyncAction`  | [Handler failures](handler-failures.md) |
| A message in the page, such as a warning       | `Alert`                              | [Alert](alert.md)                       |
| A message that goes by itself, such as "Saved" | `ToastProvider` once, and `useToast` | [Toast](toast.md)                       |
| Nothing to show yet, nothing found             | `EmptyState`                         | [EmptyState](empty-state.md)            |
| A shake for a wrong answer                     | `useShake`                           | [Shake](shake.md)                       |

## Motion and decoration

Only when somebody asks for it. `AnimatedText` `AnimatedCompactNumber`
`AnimatedDurationDisplay` show how a value changes ([Animated text](animated-text.md)).
[`AuroraGlow`](aurora-glow.md), [`StippleBackground`](stipple-background.md) and
[`InkSparkle`](ink-sparkle.md) are backgrounds and effects.

## Around the app

`ThemeProvider` sets light, dark or the theme of the system ([Themes](theme.md)).
`UIProvider` has the [effects](effects.md), the language, the time zone and the texts inside of components
([Translation](../README.md#translation)).

## What Nox does not have

Compose these inline from primitives, and say so in your answer.

| Missing                   | Nearest                                                           |
| ------------------------- | ----------------------------------------------------------------- |
| Stepper                   | `SlidingPages` with a `Text` such as "Step 2 of 3"                |
| Accordion                 | `RevealPanel` with a Button                                       |
| The progress of an upload | `FileField` with a `Progress` below it                            |
| Charts                    | `BarList` for amounts, `ActivityHeatmap` for days. None with axes |
| Round icon button         | `Button` with `iconOnly`, which is a square with round corners    |
