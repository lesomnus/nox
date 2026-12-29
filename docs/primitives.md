# Layout primitives

Arrange a page with props instead of an application stylesheet. Every primitive
renders one native element, forwards its ref and native props, and accepts
`className` and `style`.

## Rules for coding agents

1. **Primitives arrange a page.** Use Stack, Grid, Box, Layer, Spacer, Container
   and Text for its layout. For everything that is a thing, such as a button, a
   field, a menu, a dialog, a table or an avatar, use the component that Nox has.
   Find it in the [component index](components.md) before you build something.
2. **Do not create components on your own.** Write the page as one, with Nox
   components inside primitives, even if something repeats a few times. Use `map`
   for lists. No wrappers for tidiness, such as a `SettingsSection` or a
   `MemberRow`, and no second version of what Nox has. Make a component only when a
   person asks for one, and then only that one.
   [The last part](#when-you-are-asked-for-a-component) is for that case.
3. **If Nox has nothing for a part, say so.** Take the nearest component, or
   arrange primitives inline. Then tell the person in your answer what was missing
   and what you used instead, so that they can decide.

One function per page or route is not a component in this sense. Neither is a
state, a type or a list of data beside it.

Where to look: [Set up a page](#set-up-a-page) ·
[Which component](#which-component) · [Page layouts](#page-layouts) ·
[Reference](#reference) · [Tokens](#tokens) · [Sizing](#sizing) ·
[Responsive layouts](#responsive-layouts) · [Accessibility](#accessibility) ·
[Common mistakes](#common-mistakes). Everything that this page refers to is in the
package, except in its last part.

## Set up a page

Set `margin: 0` on `body` in `index.html`, and give the page a surface. Nox does
not style `body`: without this the text of the default dark theme is on a white
page. The font needs nothing, because the stylesheet sets it on `html`.

```html
<body style="margin: 0"></body>
```

```tsx
import "@lesomnus/nox/styles.css"; // once in the app, the only stylesheet
import { useState } from "react";
import {
  Box,
  Button,
  Container,
  FormField,
  Grid,
  Stack,
  Text,
  ThemeProvider,
} from "@lesomnus/nox";

export default function App() {
  const [name, setName] = useState("");
  return (
    <ThemeProvider>
      <Box background="canvas" color="text" minHeight="100dvh">
        <main>
          <Container maxWidth={720} paddingY="xl">
            <Stack gap="lg">
              <Stack direction="row" align="center" gap="sm">
                <Text as="h1" variant="title" width="fill" truncate>
                  Profile
                </Text>
                <Button type="button" variant="solid">
                  Save
                </Button>
              </Stack>
              <Stack padding="lg" radius="lg" background="surface">
                <Grid columns={2} below={{ width: 480, columns: 1 }} gap="md">
                  <FormField label="Name">
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </FormField>
                  <FormField label="Locale">
                    <input name="locale" />
                  </FormField>
                </Grid>
              </Stack>
            </Stack>
          </Container>
        </main>
      </Box>
    </ThemeProvider>
  );
}
```

The model of the layout:

1. **Stack** puts children in a column, or in a row with `direction="row"`.
   **Grid** makes columns. **Layer** puts things on top of each other. **Box** is
   one region. **Container** centers a page.
2. **`gap` of the parent makes the space** between elements. There is no margin.
   `padding` makes the space inside an element.
3. **A child says how large it is**: `width="fill"`, `width="hug"` or a number.
4. **In a row, one child fills and the others keep their size.** Give the one with
   the long text `width="fill"`.
5. **Use token names** (`gap="md"`, `background="surface"`) before numbers and CSS.
6. **`below` changes the layout when the element itself is narrow.** It does not
   look at the screen.
7. **`Text` is for every text.** `as` is the HTML element, `variant` the look.
8. **Containers render a `div`.** Give one another meaning with `as`, such as
   `as="main"`. See [Accessibility](#accessibility).
9. **What no prop covers goes into `style`**, such as `scrollMarginBlock`.

## Which component

The usual ones. The [component index](components.md) has all of them, and
[what Nox does not have](components.md#what-nox-does-not-have).

| Part of a page                                      | Use                                                                                |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A button                                            | `Button` with `variant` `default`, `solid`, `outline` or `toolbar`                 |
| Commands behind a "more" button                     | `ActionMenu`                                                                       |
| A labelled input, textarea or select                | [`FormField`](form.md) around the native element                                   |
| A menu to choose a value                            | `ValueMenu`, with `name` if a form sends the value                                 |
| On and off                                          | [`Switch`](switch.md), also in a form. `Checkbox` for consent, or several of a few |
| A question before a deletion                        | [`Dialog`](dialog.md), or `ConfirmButton` for something small                      |
| A panel from the side                               | [`Drawer`](drawer.md) with a `Card fill`                                           |
| A card with a title bar, a close button or a footer | [`Card`](card.md). Not for pictures or plain surfaces                              |
| Titled sections, one below the other                | [`SectionLayout`, `SectionGroup`, `Section`, `SectionHeading`](section-layout.md)  |
| Records in columns                                  | `ResourceTable` in [an app layout](app-layout.md), or [`Table`](table.md)          |
| Label and value pairs                               | `DescriptionList`                                                                  |
| A person                                            | `Avatar`                                                                           |
| Dates                                               | `DateTime`, `RelativeTime`                                                         |
| Tabs, or one of a few                               | [`Tabs`](tabs.md), `SegmentedControl`                                              |
| A part that scrolls                                 | [`ScrollArea`](scroll-area.md)                                                     |
| Loading                                             | [`Skeleton`](skeleton.md), [`Progress`](progress.md)                               |
| A failed action                                     | [`ActionError`](handler-failures.md)                                               |

How those without an example in their guide are used:

```tsx
import {
  Avatar,
  Button,
  FormField,
  Icon,
  RelativeTime,
  Stack,
  Text,
  ValueMenu,
} from "@lesomnus/nox";
import { useState } from "react";

const roles = [
  { value: "all", label: "All roles" },
  { value: "admin", label: "Admin" },
];

export function Controls({ remove }: { remove: () => void }) {
  const [role, setRole] = useState("all");
  return (
    <Stack gap="md" padding="lg" radius="lg" background="surface">
      <FormField label="Role">
        <ValueMenu
          label="Role"
          value={role}
          options={roles}
          choose={setRole}
          alignItemWithTrigger
        />
      </FormField>
      <FormField label="Country">
        <select defaultValue="kr">
          <option value="kr">Korea</option>
        </select>
      </FormField>
      <Stack direction="row" align="center" gap="sm">
        <Avatar name="Lin Wu" size={32} aria-hidden />
        <Text width="fill" truncate>
          Lin Wu
        </Text>
        <RelativeTime value="2026-01-01T09:00:00Z" />
      </Stack>
      <Stack direction="row" wrap justify="end" gap="sm">
        <Button type="button" aria-label="Edit">
          <Icon name="edit" />
        </Button>
        <Button type="button" variant="outline" onClick={remove}>
          <Text color="danger">Delete</Text>
        </Button>
        <Button type="submit" variant="solid">
          Save
        </Button>
      </Stack>
    </Stack>
  );
}
```

Between two that fit:

- **Grid or SectionGroup for columns?** `SectionGroup columns` for Sections with
  shares of the width. Grid for everything else, and for a sidebar of fixed width.
  `collapseAt` applies at or below its width, `below` only below it.
- **Form or not?** `Form` arranges its fields in columns and gives them a 12px
  fixed-width font, for a compact dialog or console. For a page use a native
  `<form>` with Stack, Grid and FormField, as in [A form page](#a-form-page).
- **App shell or a sticky header?** [App shell](#an-app-shell) for a console with a
  navigation, where only the body scrolls. A [sticky header](#a-detail-page-with-a-sidebar)
  for a page that scrolls as a whole.

## Page layouts

Complete pages to start from. They use only primitives and components of Nox, and
no component is made for them. Put each into the frame of
[Set up a page](#set-up-a-page), except the app shell.

### A page with a header

```tsx
import { Button, Container, Divider, Stack, Text } from "@lesomnus/nox";

export default function BillingPage() {
  return (
    <Container maxWidth={1120} paddingY="xl">
      <Stack gap="xl">
        <Stack
          direction="row"
          align="center"
          gap="lg"
          below={{
            width: 480,
            direction: "column",
            align: "stretch",
            gap: "md",
          }}
        >
          <Stack width="fill" gap="xs">
            <Text as="h1" variant="title">
              Billing
            </Text>
            <Text as="p" variant="muted">
              Plans, invoices and the address on them.
            </Text>
          </Stack>
          <Stack direction="row" wrap gap="sm" shrink={0}>
            <Button type="button" variant="outline">
              Export
            </Button>
            <Button type="button" variant="solid">
              Change plan
            </Button>
          </Stack>
        </Stack>
        <Divider decorative />
        <Text as="p">The content of the page.</Text>
      </Stack>
    </Container>
  );
}
```

### A card grid

A plain card is a Stack with a background. Nox has no component for a statistic.

```tsx
import { Grid, Stack, Text } from "@lesomnus/nox";

const figures = [
  { label: "Active members", value: "48", change: "+4%", good: true },
  { label: "Median response", value: "2h 10m", change: "+8%", good: false },
  { label: "Satisfaction", value: "94%", change: "+1%", good: true },
  { label: "Tickets closed", value: "1,284", change: "+12%", good: true },
];

export default function FiguresPage() {
  return (
    <Grid
      columns={4}
      gap="md"
      below={[
        { width: 760, columns: 2 },
        { width: 340, columns: 1 },
      ]}
    >
      {figures.map(({ label, value, change, good }) => (
        <Stack
          key={label}
          gap="xs"
          padding="lg"
          radius="lg"
          background="surface"
        >
          <Text color="muted">{label}</Text>
          <Text variant="title">{value}</Text>
          <Text variant="caption">
            <Text color={good ? "success" : "danger"}>{change}</Text> since last
            week
          </Text>
        </Stack>
      ))}
    </Grid>
  );
}
```

### A list page

A toolbar that wraps, rows that open a record, and an empty state. PanelItemAnchor
makes a whole row a link. Rows that open nothing are a Stack with
`role="listitem"`. Do not put a button or a second link into a row that is a link.

ResourceTable shows records in columns, with an empty state of its own. On a narrow
screen it scrolls sideways, so use rows like these if a phone has to show
everything. A Grid in the row, with `below`, gives columns that stack.

```tsx
import {
  Avatar,
  Box,
  Button,
  FormField,
  PanelItemAnchor,
  Stack,
  Text,
  ValueMenu,
} from "@lesomnus/nox";
import { useState } from "react";

const people = [
  { name: "Lin Wu", email: "lin@example.com", role: "admin", state: "Active" },
  { name: "Ana Ruiz", email: "ana@example.com", role: "member", state: "Away" },
];
const roles = [
  { value: "all", label: "All roles" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];

export default function PeoplePage() {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const shown = people.filter(
    (person) =>
      (role === "all" || person.role === role) &&
      `${person.name} ${person.email}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <Stack gap="lg" padding="lg" radius="lg" background="surface">
      <Stack role="search" direction="row" wrap gap="sm">
        <FormField label="Search" grow={3} basis={200}>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </FormField>
        <FormField label="Role" grow={1} basis={120}>
          <ValueMenu
            label="Role"
            value={role}
            options={roles}
            choose={setRole}
            alignItemWithTrigger
          />
        </FormField>
      </Stack>
      {shown.length > 0 ? (
        <Stack role="list" aria-label="People" gap="xs">
          {shown.map((person) => (
            <Box key={person.email} role="listitem">
              <PanelItemAnchor href={`#/people/${person.email}`}>
                <Stack
                  direction="row"
                  align="center"
                  gap="md"
                  width="fill"
                  paddingY="xs"
                >
                  <Avatar name={person.name} size={40} aria-hidden />
                  <Stack width="fill">
                    <Text weight="semibold" truncate title={person.name}>
                      {person.name}
                    </Text>
                    <Text variant="caption" truncate title={person.email}>
                      {person.email}
                    </Text>
                  </Stack>
                  <Text variant="muted">{person.state}</Text>
                </Stack>
              </PanelItemAnchor>
            </Box>
          ))}
        </Stack>
      ) : (
        <Stack align="center" gap="md" paddingY="xl">
          <Text align="center">Nobody matches this search.</Text>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setQuery("");
              setRole("all");
            }}
          >
            Clear filters
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
```

### A form page

Two columns that stack, a hint and an error, and actions that stay in sight.
`hint` and `error` of FormField are read with the control, and `error` marks it as
invalid. The label of a field starts 10px from the edge of the control, which is
`--ui-form-control-radius`. Text beside it uses the same. `label` of Switch is only
for screen readers, so show the text as well.

```tsx
import {
  Button,
  Container,
  Divider,
  FormField,
  Grid,
  Stack,
  Switch,
  Text,
} from "@lesomnus/nox";
import { useState } from "react";

const inset = "var(--ui-form-control-radius)";

export default function ContactPage() {
  const [email, setEmail] = useState("");
  const [news, setNews] = useState(false);
  const invalid = email !== "" && !email.includes("@");
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <Container maxWidth={960} paddingY="xl">
        <Grid
          role="group"
          aria-labelledby="contact"
          columns={["1fr", "2fr"]}
          below={{ width: 640, columns: 1 }}
          columnGap="xl"
          rowGap="md"
          align="start"
        >
          <Stack gap="xs">
            <Text as="h2" variant="heading" id="contact">
              Contact
            </Text>
            <Text as="p" variant="muted">
              How we reach you.
            </Text>
          </Stack>
          <Stack gap="md" padding="md" radius="lg" background="surface">
            <FormField
              label="Email"
              required
              hint="Used to sign in."
              error={invalid && "Enter a full address."}
            >
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </FormField>
            <Stack direction="row" align="center" gap="md" paddingX={inset}>
              <Text width="fill">Product news</Text>
              <Switch label="Product news" checked={news} onChange={setNews} />
            </Stack>
          </Stack>
        </Grid>
      </Container>
      <Stack background="canvas" sticky="bottom">
        <Divider decorative />
        <Container maxWidth={960} paddingY="sm">
          <Stack direction="row" justify="end" gap="sm">
            <Button type="button">Cancel</Button>
            <Button type="submit" variant="solid">
              Save
            </Button>
          </Stack>
        </Container>
      </Stack>
    </form>
  );
}
```

The bar at the bottom can cover a field that gets the focus. If the form is longer
than a screen, give its controls `style={{ scrollMarginBlock: 72 }}`. To ask before
a deletion, see [Confirm a deletion](dialog.md#confirm-a-deletion).

### A detail page with a sidebar

A header that stays, a sidebar that goes under the content, a picture with a badge
and a button on it, and a part that scrolls on its own.

```tsx
import {
  Box,
  Button,
  Container,
  DescriptionList,
  Divider,
  Grid,
  Icon,
  Image,
  Layer,
  LayerItem,
  ScrollArea,
  Stack,
  Text,
} from "@lesomnus/nox";

const events = ["Uploaded a new version", "Changed the status", "Commented"];

export default function ClipPage({ src }: { src: string }) {
  return (
    <>
      <Box as="header" background="canvas" sticky="top">
        <Container maxWidth={1120} paddingY="sm">
          <Stack direction="row" align="center" gap="sm">
            <Button type="button" aria-label="Back">
              <Icon name="back" />
            </Button>
            <Text as="h1" variant="heading" width="fill" truncate>
              Interview with the keeper of the lighthouse
            </Text>
            <Button type="button" variant="solid">
              Share
            </Button>
          </Stack>
        </Container>
        <Divider decorative />
      </Box>
      <Container maxWidth={1120} paddingY="xl">
        <Grid
          columns={["1fr", 320]}
          below={{ width: 800, columns: 1 }}
          gap="xl"
          align="start"
        >
          <Stack role="main" gap="sm">
            <Layer>
              <Image
                src={src}
                alt="The lighthouse in the evening"
                width="fill"
                ratio="16 / 9"
                radius="lg"
                placeholder="raised"
              />
              <LayerItem
                anchor="top-left"
                x={8}
                y={8}
                maxWidth="calc(100% - 16px)"
                paddingX="sm"
                paddingY={2}
                radius="full"
                background="canvas"
              >
                <Text size="xs" truncate>
                  In review
                </Text>
              </LayerItem>
              <LayerItem anchor="center">
                <Button type="button" variant="solid" aria-label="Play">
                  <Icon name="play" size="lg" />
                </Button>
              </LayerItem>
            </Layer>
            <Text as="h2" variant="subheading" lines={2}>
              The winter storms and the long nights at the coast
            </Text>
          </Stack>
          <Stack role="complementary" aria-label="Details" gap="lg">
            <Stack gap="md" padding="lg" radius="lg" background="surface">
              <Text as="h2" variant="subheading">
                Details
              </Text>
              <DescriptionList
                columns={1}
                rows={[
                  { label: "Owner", value: "Lin Wu" },
                  { label: "Status", value: "In review" },
                ]}
              />
            </Stack>
            <Stack
              height={320}
              gap="md"
              padding="lg"
              radius="lg"
              background="surface"
            >
              <Text as="h2" variant="subheading">
                Activity
              </Text>
              <ScrollArea scrollbarLabel="Scroll activity">
                <Stack role="list" gap="md">
                  {events.map((event) => (
                    <Text key={event} role="listitem">
                      {event}
                    </Text>
                  ))}
                </Stack>
              </ScrollArea>
            </Stack>
          </Stack>
        </Grid>
      </Container>
    </>
  );
}
```

- **Facts in columns that stack.** `columns` of DescriptionList stays the same at
  every width. For two columns that become one, set the tracks yourself:
  `style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, max(240px, 40%)), 1fr))" }}`.
- **Scrolling.** The page scrolls by itself. For a part of it, give a Stack a
  `height` and put a [ScrollArea](scroll-area.md) into it. A `height` in the
  `style` of the ScrollArea has no effect inside a Stack. Its handle is 8px outside
  of it, in the padding of the Stack. It paints its background as `surface`. On
  another one set `--ui-scroll-area-background` in its `style`.
- **Sticky** needs a background, a `zIndex`, and no ancestor with `overflow`. It
  stays only as long as its parent is on the screen, so put it directly into the
  page. `zIndex: 1` is enough, because Layer and ScrollArea keep their layers
  inside.
- **A drawer instead of stacking** needs a media query. See
  [When to use CSS](#when-to-use-css-instead).

### An app shell

A navigation and a toolbar that never move, and a body that scrolls. AppShell sets
the background, the text color and the font. It does not hide the navigation on a
small screen, so this page puts the same links into a Drawer there. See
[App layout](app-layout.md) for lists of records and a search in the toolbar.

```tsx
import {
  AppShell,
  Button,
  Card,
  DetailPage,
  Drawer,
  NavigationPanel,
  PageToolbar,
  PanelItemAnchor,
  Section,
  SectionGroup,
  SectionHeading,
  Text,
  ThemeProvider,
} from "@lesomnus/nox";
import { useState } from "react";

export default function ProjectPage() {
  const [menu, setMenu] = useState(false);
  const links = (
    <>
      <PanelItemAnchor
        href="#/projects"
        aria-current="page"
        onClick={() => setMenu(false)}
      >
        Projects
      </PanelItemAnchor>
      <PanelItemAnchor href="#/members" onClick={() => setMenu(false)}>
        Members
      </PanelItemAnchor>
    </>
  );
  return (
    <ThemeProvider>
      <AppShell
        navigation={
          <nav aria-label="Main" className="wide-only">
            <NavigationPanel title="Console">{links}</NavigationPanel>
          </nav>
        }
      >
        <DetailPage
          scrollbarLabel="Scroll project"
          toolbar={
            <PageToolbar
              center={
                <Text as="h1" variant="subheading" truncate>
                  The lighthouse at the end of the northern coast
                </Text>
              }
              actions={<Button type="button">Edit</Button>}
            >
              <Button
                type="button"
                className="narrow-only"
                aria-haspopup="dialog"
                onClick={() => setMenu(true)}
              >
                Menu
              </Button>
            </PageToolbar>
          }
        >
          <SectionGroup>
            <Section aria-labelledby="about">
              <SectionHeading title="About" titleId="about" />
              <Text as="p">Four parts, one per season.</Text>
            </Section>
          </SectionGroup>
        </DetailPage>
      </AppShell>
      <Drawer
        open={menu}
        onClose={() => setMenu(false)}
        side="left"
        width={280}
        aria-label="Navigation"
      >
        <Card
          fill
          title="Console"
          close={() => setMenu(false)}
          closeLabel="Close navigation"
        >
          <nav aria-label="Main">{links}</nav>
        </Card>
      </Drawer>
    </ThemeProvider>
  );
}
```

```css
/* Imported after @lesomnus/nox/styles.css */
.wide-only {
  display: grid;
  width: 220px;
  height: 100%;
}
.narrow-only {
  display: none;
}
@media (width < 800px) {
  .wide-only {
    display: none;
  }
  .narrow-only {
    display: inline-flex;
  }
}
```

- `center` of PageToolbar is at most 420px wide. A long title is better in the
  children, with `width="fill"`.
- DetailPage renders the `main` and has gutters. Inside of it use Grid and Stack, or
  a Container with `gutter={0}`.

## Reference

Each block lists the props that Nox adds, with the types of the package. A `?`
marks an optional prop. A comment gives the default where there is one.

| Component                                                                     | Renders                        | Also accepts                                                |
| ----------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------- |
| `Box` `Stack` `Grid` `GridItem` `Layer` `LayerItem` `AspectRatio` `Container` | `div`                          | [Sizing](#sizing-props) and [surface](#surface-props) props |
| `Text`                                                                        | `span`, or the element in `as` | [Sizing](#sizing-props) props                               |
| `Image`                                                                       | `img`                          | [Sizing](#sizing-props) props                               |
| `Spacer` `Divider`                                                            | `div` without children         | Nothing more                                                |
| `Icon`                                                                        | `svg`                          | Nothing more                                                |

All of them take `ref`, `className`, `style`, `id`, `role`, `data-*`, `aria-*`,
event handlers and the other attributes of their element. The prop types are
exported: `BoxProps` `StackProps` `GridProps` `GridItemProps` `TextProps`
`LayerItemProps` `AspectRatioProps` `ImageProps` `DividerProps` `IconProps`
`ContainerProps`. Layer takes `BoxProps`. They include `ref` and the attributes.

### Values

```ts
type Size = "fill" | "hug" | number | (string & {});
type Spacing = number | ThemeToken<"space"> | Css;
type ColorValue = ThemeToken<"color"> | Css;
type RadiusValue = number | ThemeToken<"radius"> | Css;
type FontSizeValue = number | ThemeToken<"fontSize"> | Css;
type SelfAlignment = "start" | "center" | "end" | "stretch" | "baseline";
type BelowRules<T> = Below<T> | readonly Below<T>[];
```

`ThemeToken<"space">` is a name from [Tokens](#tokens). A number is CSS pixels.
`Css` and `string & {}` are any CSS value as a string. `Below<T>` is
`{ width: number }` with any of the props of `T`.

### Sizing props

```ts
type LayoutItemProps = {
  width?: Size;
  height?: Size;
  minWidth?: CSSProperties["minWidth"];
  maxWidth?: CSSProperties["maxWidth"];
  minHeight?: CSSProperties["minHeight"];
  maxHeight?: CSSProperties["maxHeight"];
  grow?: number; // share of the free space along the parent's direction
  shrink?: number; // 0 keeps the size when space is short
  basis?: Spacing; // size along the parent's direction before growing
  alignSelf?: SelfAlignment; // overrides the parent's align for this child
  justifySelf?: Exclude<SelfAlignment, "baseline">; // inside a Grid only
};
```

`BoxProps` adds these to the sizing props and the surface props, for every container:

```ts
type BoxProps = {
  as?: BoxElement; // default "div"
  sticky?: "top" | "bottom"; // stays at this edge while its parent is in view
  stickyOffset?: Spacing; // distance kept from that edge
};
type BoxElement =
  | "div"
  | "main"
  | "section"
  | "article"
  | "aside"
  | "header"
  | "footer"
  | "nav"
  | "form"
  | "ul"
  | "ol"
  | "li";
```

`sticky` works in the nearest ancestor that scrolls. An ancestor with
`overflow="hidden"` counts as one, so use `"clip"` there. Give the element a
`background`, because content scrolls under it. In a row or a Grid it also needs
`alignSelf="start"`: a stretched one is as tall as its parent and has no way to go.
LayerItem has no `sticky`, because it already has a place.

### Surface props

```ts
type SurfaceProps = {
  padding?: Spacing;
  paddingX?: Spacing; // left and right, overrides padding
  paddingY?: Spacing; // top and bottom, overrides padding
  paddingTop?: Spacing; // a side overrides padding and the axis
  paddingRight?: Spacing;
  paddingBottom?: Spacing;
  paddingLeft?: Spacing;
  radius?: RadiusValue;
  background?: ColorValue; // a token or any CSS background
  border?: ColorValue; // a token draws a 1px line, or any CSS border
  borderTop?: ColorValue; // one side, overrides border
  borderRight?: ColorValue;
  borderBottom?: ColorValue;
  borderLeft?: ColorValue;
  color?: ColorValue; // text color, inherited by the content
  overflow?: CSSProperties["overflow"];
};
```

`border` draws all four sides, and `borderBottom="line"` one. For a line between two
children use a `<Divider decorative />`.

### Stack

```ts
type StackLayout = {
  direction?: "row" | "column"; // default "column"
  gap?: Spacing;
  rowGap?: Spacing; // between lines that wrapped, or in a column
  columnGap?: Spacing; // between children on one line
  align?: "start" | "center" | "end" | "stretch" | "baseline"; // across the direction
  justify?:
    | "start"
    | "center"
    | "end"
    | "space-between"
    | "space-around"
    | "space-evenly"; // along it
  wrap?: boolean;
};
type StackProps = {
  below?: BelowRules<StackLayout>;
};
```

`align` and `justify` take `"start"` and `"end"`, not `"flex-start"`.

### Grid

```ts
type GridLayout = {
  columns?: GridTracks; // default 1
  rows?: GridTracks;
  gap?: Spacing;
  rowGap?: Spacing;
  columnGap?: Spacing;
  align?: "start" | "center" | "end" | "stretch" | "baseline"; // up and down in the cell
  justify?: "start" | "center" | "end" | "stretch"; // left and right in the cell
};
type GridTracks = number | string | readonly (number | string)[];
type GridProps = {
  below?: BelowRules<GridLayout>;
};
```

### GridItem

```ts
type GridItemProps = {
  span?: number; // default 1, never more than the grid has
  rowSpan?: number; // default 1
  column?: number; // first column line, from 1
  row?: number; // first row line, from 1
};
```

### Text props

```ts
type TextProps = {
  as?:
    | "span"
    | "p"
    | "div"
    | "strong"
    | "em"
    | "small"
    | "code"
    | "h1"
    | "h2"
    | "h3"
    | "h4"
    | "h5"
    | "h6"; // default "span"
  variant?:
    | "body"
    | "title"
    | "heading"
    | "subheading"
    | "muted"
    | "caption"
    | "mono"; // default "body"
  color?: ColorValue;
  size?: FontSizeValue;
  weight?: "regular" | "medium" | "semibold" | "bold";
  font?: ThemeToken<"font">;
  align?: "start" | "center" | "end";
  wrap?: "wrap" | "nowrap" | "balance" | "pretty";
  truncate?: boolean; // one line with an ellipsis
  lines?: number; // at most this many lines with an ellipsis
};
```

### Layer and LayerItem

Layer has no props of its own.

```ts
type LayerAnchor =
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "center"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right";
type LayerItemProps = {
  anchor?: LayerAnchor; // default "top-left"
  x?: number; // default 0, pixels inward from the anchored side
  y?: number; // default 0
};
```

### AspectRatio

```ts
type AspectRatioProps = {
  ratio: NonNullable<CSSProperties["aspectRatio"]>; // "16 / 9" or 1.5
};
```

### Image

```ts
type ImageProps = {
  alt: string; // "" when it is decorative
  fit?: CSSProperties["objectFit"]; // default "cover"
  position?: CSSProperties["objectPosition"]; // default "center"
  ratio?: CSSProperties["aspectRatio"];
  radius?: RadiusValue;
  placeholder?: ColorValue; // shown until the image has loaded
};
```

### Icon

```ts
type IconName =
  | "add"
  | "arrow-left"
  | "back"
  | "ban"
  | "cancel"
  | "check"
  | "close"
  | "confirm"
  | "edit"
  | "ellipsis"
  | "enable"
  | "erase"
  | "filter"
  | "funnel"
  | "hamburger"
  | "magnifying-glass"
  | "menu"
  | "more"
  | "pause"
  | "pencil"
  | "play"
  | "plus"
  | "revoke"
  | "search"
  | "suspend"
  | "trash"
  | "x";
type IconProps = {
  name: IconName;
  size?: ThemeToken<"iconSize"> | number | (string & {}); // default "md"
  color?: ColorValue;
  label?: string; // only for an icon with a meaning of its own
};
```

There are no other icons. For another shape render your own `svg` with
`fill="currentColor"`.

### Divider and Spacer

Spacer has no props of its own. It takes the free space of a row or a column.

```ts
type DividerProps = {
  vertical?: boolean; // default false, true belongs in a row
  decorative?: boolean; // default false, which is a semantic separator
  color?: ColorValue; // default line
};
```

### Container

```ts
type ContainerProps = {
  maxWidth?: number | string; // default 600px, excluding the gutters
  gutter?: Spacing; // default 4% of the parent, between 12px and 36px
};
```

The default width suits a form. Give a dashboard something like
`maxWidth={1120}`. Use `gutter` for the sides, because `padding` and `paddingX`
replace the gutters. `paddingY` is fine.

## Tokens

Token names work in the props named here. The values are those of the default
theme. Prefer a name to a number: names follow the theme.

| Name  | Gaps, padding, `basis`, `gutter` | `radius` | Text `size` | Icon `size` |
| ----- | -------------------------------- | -------- | ----------- | ----------- |
| `xs`  | 4px                              | 2px      | 11px        |             |
| `sm`  | 8px                              | 4px      | 12px        | 14px        |
| `md`  | 12px                             | 6px      | 0.875rem    | 16px        |
| `lg`  | 16px                             | 10px     | 0.9375rem   | 20px        |
| `xl`  | 24px                             | 12px     | 1.25rem     |             |
| `2xl` | 32px                             |          | 1.5rem      |             |
| `3xl` | 48px                             |          |             |             |
| `4xl` | 64px                             |          |             |             |

`radius` also has `full` for pills and circles. Text `font` is `sans` or `mono`.

| Color         | Dark      | Light     | For                                             |
| ------------- | --------- | --------- | ----------------------------------------------- |
| `text`        | `#ededed` | `#121212` | Text. Set it on the page once                   |
| `value`       | `#cccccc` | `#333333` | Numbers and values next to labels               |
| `muted`       | `#a0a0a0` | `#5f5f5f` | Secondary text                                  |
| `subtle`      | `#888888` | `#777777` | Separators and hints that nobody has to read    |
| `brand`       | `#d9ff30` | `#d9ff30` | The accent. Too light for text in a light theme |
| `success`     | `#70b584` | `#2f8250` | Good news                                       |
| `danger`      | `#db7070` | `#9c3737` | Errors and destructive actions                  |
| `canvas`      | `#101010` | `#fcfcfc` | The page                                        |
| `surface`     | `#181818` | `#f7f7f7` | Cards and panels on the page                    |
| `raised`      | `#282828` | `#e6e6e6` | A part that stands out from a card              |
| `field`       | `#111111` | `#fbfbfb` | Form controls. Almost the same as `canvas`      |
| `selected`    | `#303030` | `#cfcfcf` | A selected row or option                        |
| `line`        | `#303030` | `#cfcfcf` | Borders and dividers                            |
| `line-strong` | `#484848` | `#b7b7b7` | Borders that have to be seen                    |

`field` is almost the color of `canvas`, so a FormField or an Avatar that is directly
on the page gets an outline. On a Card, a Section, a Dialog and a container with
`background="surface"` or `"raised"` it has none. Another background of your own does
not count: set `--ui-form-control-outline` and `--ui-avatar-outline` to
`transparent` there if the outline is too much.

`themeTokens` has the CSS of each name as plain data, for a value in `style`:
`themeTokens.color.surface`. Its groups are `space` `color` `radius` `fontSize`
`font` `iconSize`. To change a value for the app set the `--ui-*` custom property
behind it. See [Component contract](contract.md#styles) and [Themes](theme.md).

## Sizing

Each axis has one of three behaviors. `width` and `height` also accept any CSS
size as a string.

| Behavior | Prop                            | Result                                            |
| -------- | ------------------------------- | ------------------------------------------------- |
| Hug      | `width="hug"`                   | Follows the content, up to the available space    |
| Fill     | `width="fill"`, with `grow={n}` | Takes the free space, shared with siblings by `n` |
| Fixed    | `width={320}`                   | Stays at 320px, even when siblings need space     |

- Along the direction of the parent, `fill` shares what is left. Across it, and in
  a Grid or a plain element, it is 100%.
- `minWidth`, `maxWidth`, `minHeight` and `maxHeight` always limit the result.
- `grow`, `shrink` and `basis` refine one child along the parent's direction.
- Put these props on the child itself. A wrapper is only needed for a component
  without them, such as Button.
- Without a width a child follows its parent: it stretches in a column and hugs
  its content in a row.
- `height="fill"` needs a parent with a height. Give the page
  `minHeight="100dvh"` or `height="100dvh"`.

Fill siblings divide the space that is left after padding. Use
`<Grid columns={["1fr", "2fr"]}>` when the outer widths must be exactly 1:2.

### Long text in a row

A child of a row does not become narrower than its content unless something
allows it. This decides whether a long name is cut off or pushes the button out
of the page.

```tsx
import { Box, Stack, Text } from "@lesomnus/nox";

export function Names({ name }: { name: string }) {
  return (
    <Stack gap="md">
      {/* The text fills. The button is at the end of the row. */}
      <Stack direction="row" gap="sm">
        <Text width="fill" truncate>
          {name}
        </Text>
        <Box width={96}>Open</Box>
      </Stack>

      {/* Text alone may shrink. The button follows a short name. */}
      <Stack direction="row" gap="sm">
        <Text truncate>{name}</Text>
        <Box width={96}>Open</Box>
      </Stack>

      {/* A Stack or Box around the text needs the permission too. */}
      <Stack direction="row" gap="sm">
        <Stack width="fill">
          <Text truncate>{name}</Text>
          <Text variant="caption">Member</Text>
        </Stack>
        <Box width={96}>Open</Box>
      </Stack>
    </Stack>
  );
}
```

- `width="fill"` includes `minWidth={0}`. For a Box or a Stack that hugs, write
  `shrink={1} minWidth={0}`.
- A Button in a row shrinks too, and breaks its label into two lines. Give the
  text beside it `width="fill"`, or put the buttons into
  `<Stack direction="row" gap="sm" shrink={0}>`.
- `truncate` needs a limited width. In a Stack with `align="start"` or
  `align="center"` the text is as wide as its content, so add `maxWidth="100%"`.
- Text breaks a word that is longer than its line, so an email address or a path
  can break anywhere. Use `truncate` for these and put the full value in `title`.
- In a tight row this also breaks an ordinary word: every Text shrinks, down to a few
  letters. Say which one keeps its words, with `shrink={0}` for a short label, or
  `minWidth="min-content"` for a longer one that may wrap between words. Or let the
  row `wrap`.

### Wrapping rows

`width="fill"` starts from zero, so such children become narrow and never wrap.
Say from which width on they need a line of their own:

```tsx
import { Box, Stack } from "@lesomnus/nox";

export const Filters = () => (
  <Stack direction="row" wrap gap="sm">
    <Box width="fill" minWidth={220}>
      Search
    </Box>
    <Box width="fill" minWidth={120}>
      Role
    </Box>
    <Box width="fill" minWidth={120}>
      Status
    </Box>
  </Stack>
);
```

Children that keep their size, such as buttons and tags, only need `wrap`.

FormField takes the same props with the same meaning. `width={200}` is the width of
the control, and `width="fill" minWidth={220}` makes fields wrap. In a column or a
Grid leave the width out: the field fills by itself.

## Responsive layouts

`below` overrides layout props while the element's own content width is less than
`width`. It follows the container, so the same component works in a page and in a
narrow panel. Pass an array for several breakpoints. The narrowest match wins and
props it does not mention come from the wider rules.

```tsx
import { Stack } from "@lesomnus/nox";

export const Responsive = () => (
  <Stack
    direction="row"
    width="fill"
    gap="lg"
    below={[
      { width: 720, gap: "sm" },
      { width: 480, direction: "column", align: "stretch" },
    ]}
  />
);
```

- **Only Stack and Grid have `below`**, and it takes only the props of
  `StackLayout` and `GridLayout` in the [reference](#reference): direction,
  columns, gaps, alignment and `wrap`. It cannot change a width or a text size.
- **It cannot change padding or hide the element either**, because it measures the
  width inside the padding. Less padding would make that width larger again, so the
  rule would switch itself on and off, and a hidden element has no width that could
  bring it back. Use a [media query](#when-to-use-css-instead) for both.
- **It measures the element, not the screen.** A width of 640 inside a Container
  is reached on a screen of about 696px, because the gutters are not part of it.
  A main column beside a 320px sidebar is narrow on a wide screen, which is what
  you usually want.
- Children are never remounted. Input values, selection and focus survive.
- The width is measured before the first paint and applied before a resized frame
  is painted. Server-rendered HTML shows the wide layout until React hydrates.
- A row nested in another row hugs its content, so give a responsive one
  `width="fill"`. Its width then follows the space instead of its own layout.
- A child with `width="fill"` in a row that becomes a column is 100% wide there.
- For columns that need no breakpoint use
  `columns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))"`. Without the
  `min()` a grid narrower than 240px overflows.

### When to use CSS instead

Write a media query with a class in an app stylesheet
when a design names the size of the screen, or when something appears, disappears
or changes its padding. Import that stylesheet after the one of Nox.

```css
.menu-button {
  display: none;
}
@media (width < 800px) {
  .menu-button {
    display: block;
  }
  .sidebar {
    display: none;
  }
}
```

A sidebar that becomes a [Drawer](drawer.md) on small screens needs this: the class
hides the column and shows a button that opens the Drawer with the same content.
Stacking it under the content needs only `below`.

## Grid

- `columns={3}` makes equal tracks. `columns={[200, "1fr"]}` mixes pixels with
  flexible tracks. `fr` tracks in a list may shrink below their content. A string
  is passed to CSS unchanged, for example `"max-content minmax(0, 1fr)"`.
- Ordinary children are placed automatically. Use GridItem only for a span or a
  position.
- A `span` never exceeds the current number of columns when `columns` is a number
  or a list. When a `below` rule leaves one column, GridItem returns to automatic
  placement and the DOM order becomes the reading order. Check explicit `column`
  positions against each breakpoint with more than one column.

## Text

`as` chooses the HTML element and `variant` the appearance, so a heading level
never depends on its size.

| Variant      | Size                          | Look             |
| ------------ | ----------------------------- | ---------------- |
| `body`       | Inherited                     | Inherited        |
| `title`      | 1.5 times the inherited size  | Semibold         |
| `heading`    | 1.2 times the inherited size  | Semibold         |
| `subheading` | Inherited                     | Semibold         |
| `muted`      | Inherited                     | Color `muted`    |
| `caption`    | 0.85 times the inherited size | Color `muted`    |
| `mono`       | Inherited                     | Fixed-width font |

- Variants are relative to the text around them, which is 16px in most browsers.
  `size` is absolute and overrides the variant.
- `truncate` keeps one line and `lines={2}` limits the number of lines. Both make
  the element a block. Inside a sentence use a plain Text without them.
- `wrap="balance"` evens out short headings.
- Headings and paragraphs have no margin. The `gap` around them does it.
- Text cannot be a `label`. Put it inside a native `<label htmlFor>`, or use
  FormField.

## Layers and media

- Ordinary children of a Layer set its size. LayerItem is placed on top at a
  corner, an edge or the center. `x` and `y` move it inward, or right and down on
  a centered axis. Negative values hang outside.
- A LayerItem is as wide as its content, up to the edge of the layer. Set
  `maxWidth="calc(100% - 16px)"` to keep 8px free on both sides.
- Layer and its items do not cover anything outside: they are a stacking context
  of their own.
- AspectRatio reserves space for any content. Image needs `alt` and uses an empty
  string for decoration. For an image that follows its column write
  `width="fill" ratio="16 / 9"`. `position="50% 20%"` keeps that part visible when
  the image is cropped. `placeholder` fills the reserved area until it loads.
- Icon is decorative unless it has a `label`. A button with only an icon needs an
  `aria-label` on the button. Icon includes every Nox icon in the bundle. Import
  one from `@lesomnus/nox/icons` when size matters.
- Container centers its content and limits it to `maxWidth`, excluding the
  gutters.

## Accessibility

Layout props never reorder the DOM. Order children the way they should be read
and reached by keyboard. A Divider is a semantic separator. Add `decorative` when
a line has no meaning. Divider's `vertical` belongs in a row.

Containers render a `div`. There are two ways to give one a meaning, and both keep the
layout props and the `ref` on the same element:

- **`as`** for the parts of a page and lists: `as="main"`, `as="nav"`, `as="header"`,
  `as="form"`, `as="ul"` with `as="li"` in it. Lists have no markers and no padding,
  and keep their role in every browser. A `ref` and event handlers have the types
  of a `div`. For `action` or `noValidate` use a native `<form>` around the primitive.
- **`role`** for what has no element: `role="group"` with `aria-labelledby`.

Use one `h1` per page and give your components a `titleAs` prop for the level.

## Overriding styles

Each prop adds one class and one custom property. A host class with the same
specificity wins when its stylesheet comes later, and `style` always wins. Props
that are not set add no declaration.

## Palette presets

These familiar names are entries in the Studio palette and not components. The
search also finds them by the names other tools use, such as SizedBox, Expanded
and Flexible.

| Palette         | JSX                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| Row             | `<Stack direction="row" align="center" gap="sm">`                                                            |
| Column          | `<Stack gap="sm">`                                                                                           |
| Wrap            | `<Stack direction="row" wrap rowGap="sm" columnGap="xs">`                                                    |
| Center          | `<Stack align="center" justify="center" height={160}>`                                                       |
| Align           | `<Stack direction="row" align="start" justify="end">`, or `alignSelf` on a single child                      |
| Padding         | `<Box padding="md">`, or `padding` on the existing container                                                 |
| Fixed size      | `<Box width={96} height={96}>`                                                                               |
| Fill            | `<Box width="fill">`, or the same props on the child                                                         |
| Shrink          | `<Box shrink={1} minWidth={0}>`, or the same props on the child                                              |
| Split 1:2       | `<Grid columns={["1fr", "2fr"]} gap="md" below={{ width: 480, columns: 1 }}>`                                |
| Title           | `<Text variant="title" as="h1">`                                                                             |
| Heading         | `<Text variant="heading" as="h2">`                                                                           |
| Text field      | `<FormField label="Label"><input /></FormField>`                                                             |
| Text area       | `<FormField label="Label"><textarea rows={3} /></FormField>`                                                 |
| Section columns | `<SectionGroup columns="2fr 3fr" collapseAt={400}>` with a [`SectionColumn`](section-layout.md) on each side |
| Discussion      | `<Stack>` with [comments](comment.md), reactions, a reply and a composer                                     |

## Common mistakes

Seen in screens that coding agents built with this package:

| What went wrong                                                                                   | Instead                                                                                            |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `SettingsSection`, `ToggleRow`, `MemberRow` or `MediaCard` made for one page, without being asked | Write them inline. See the [rules](#rules-for-coding-agents)                                       |
| Nothing said about the statistic, the badge or the empty state that Nox does not have             | Name it in the answer                                                                              |
| A Stack with `maxWidth` that became as narrow as its text                                         | Its parent centers it, so it hugs. Add `width="fill"` next to `maxWidth`                           |
| Short words broken in the middle in a tight row                                                   | `shrink={0}` or `minWidth="min-content"` for that Text. See [Sizing](#long-text-in-a-row)          |
| An email address broken in the middle of a word on a phone                                        | `truncate` and `title`. Do not use `lines` for a value without spaces                              |
| A status or a button that left the name 90px on a phone                                           | Give the row `below` with `direction: "column"`, or make the end part shorter                      |
| "Stack below 640px" that happened at 696px of the screen                                          | `below` measures the element. Subtract the gutters, or use a media query for a screen size         |
| A breakpoint so small that it never applied                                                       | Compute the narrowest width: 320px of screen minus the gutters is 296px                            |
| Two sizes of text for no reason: 16px controls beside 14px text                                   | Set `size` for all text of a component, or leave it out                                            |
| `fontFamily` in `style` of the page                                                               | Not needed. The stylesheet sets the font on `html`                                                 |
| Truncated text that is as wide as its content                                                     | The parent has `align="start"`, or a hugging Stack is around it. See [Sizing](#long-text-in-a-row) |
| A button that submits the form by accident                                                        | Button has no default `type`. Write `type="button"`                                                |

## When you are asked for a component

Only for a person who asks for one, such as "make a reusable component for the form
actions". Otherwise write the page as in [Page layouts](#page-layouts). Make the one
that was asked for and no helpers around it. Build it out of Nox components, so that
it adds an arrangement and not a new kind of button or field.

The rules, and what each prevents:

1. **Extend the props of the root primitive** (`StackProps`, `GridProps`), so that
   a page can size, place, label and test your component. `ref` is one of these
   props in React 19. `forwardRef` is not needed.
2. **`Omit` the names that you redefine.** `title` is a native attribute, so
   `Omit<StackProps, "title">`. Check `content`, `label`, `onPlay` and `onSelect`
   as well.
3. **Your defaults first, then `{...props}`.** Whatever a page passes wins. `below`
   is replaced and not merged. Never put `{...props}` on an inner element.
4. **Merge `style` only if you set one yourself**: `style={{ top: 0, ...style }}`.
   Otherwise it is in `props`, as is `className`.
5. **Do not set an outer width or outer space.** The parent decides. The exception
   is a component with `below`: default to `width="fill"`, or it hugs in a row.
6. **Let long content through.** Every text that comes from data gets `truncate`,
   `lines`, or space to wrap. Try a 60-letter name.
7. **Set `padding`, not `paddingX` and `paddingY`, where they are equal.** Otherwise
   the `padding` of a page has no effect, because an axis overrides it.

### Form actions

```tsx
import { Button, Stack, type StackProps } from "@lesomnus/nox";

export type FormActionsProps = Omit<StackProps, "children"> & {
  changed: boolean;
  onCancel: () => void;
};

/** Put it inside the form: Save submits it. */
export function FormActions({ changed, onCancel, ...props }: FormActionsProps) {
  return (
    <Stack direction="row" justify="end" gap="sm" {...props}>
      <Button type="button" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" variant="solid" disabled={!changed}>
        Save
      </Button>
    </Stack>
  );
}
```

A bar that stays at the bottom belongs to the page, as in
[A form page](#a-form-page), and not to this component.

### A wrapper: page header

```tsx
import { Stack, Text, type StackProps, type TextProps } from "@lesomnus/nox";
import type { ReactNode } from "react";

export type PageHeaderProps = Omit<StackProps, "title" | "children"> & {
  title: ReactNode;
  titleAs?: TextProps["as"];
  description?: ReactNode;
  /** Buttons at the end of the row, or below the text when it is narrow. */
  actions?: ReactNode;
};

export function PageHeader({
  title,
  titleAs = "h1",
  description,
  actions,
  ...props
}: PageHeaderProps) {
  return (
    <Stack
      direction="row"
      align="center"
      gap="lg"
      width="fill"
      below={{ width: 480, direction: "column", align: "stretch", gap: "md" }}
      {...props}
    >
      <Stack width="fill" gap="xs">
        <Text as={titleAs} variant="title">
          {title}
        </Text>
        {description != null && (
          <Text as="p" variant="muted">
            {description}
          </Text>
        )}
      </Stack>
      {actions != null && (
        <Stack direction="row" wrap gap="sm" shrink={0}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}
```

### A card and a list row

```tsx
import { Avatar, Stack, Text, type StackProps } from "@lesomnus/nox";
import { useId, type ReactNode } from "react";

export type PanelProps = Omit<StackProps, "title"> & { title: ReactNode };

export function Panel({ title, children, ...props }: PanelProps) {
  const id = useId();
  return (
    <Stack
      role="group"
      aria-labelledby={id}
      gap="md"
      padding="lg"
      radius="lg"
      background="surface"
      {...props}
    >
      <Text as="h2" variant="subheading" id={id}>
        {title}
      </Text>
      {children}
    </Stack>
  );
}

export type PersonRowProps = Omit<StackProps, "children"> & {
  name: string;
  email: string;
  /** A status or a button. It keeps its width. */
  end?: ReactNode;
};

/** Put rows into <Stack role="list">. */
export function PersonRow({ name, email, end, ...props }: PersonRowProps) {
  return (
    <Stack role="listitem" direction="row" align="center" gap="md" {...props}>
      <Avatar name={name} size={40} aria-hidden />
      <Stack width="fill">
        <Text weight="semibold" truncate title={name}>
          {name}
        </Text>
        <Text variant="caption" truncate title={email}>
          {email}
        </Text>
      </Stack>
      {end != null && (
        <Stack direction="row" gap="sm" shrink={0}>
          {end}
        </Stack>
      )}
    </Stack>
  );
}
```

### A form row

FormField labels a native control that is its only child, and connects `hint` and
`error` with it. The label starts 10px from the edge of the control, which is
`--ui-form-control-radius`. Text beside it uses the same.

```tsx
import {
  FormField,
  Stack,
  Switch,
  Text,
  type FormFieldProps,
  type StackProps,
} from "@lesomnus/nox";
import type { ComponentPropsWithRef, ReactNode, Ref } from "react";

const inset = "var(--ui-form-control-radius)";

export type TextRowProps = Omit<FormFieldProps, "children"> & {
  /** For the input. The other props and `ref` belong to the row. */
  input?: ComponentPropsWithRef<"input"> & { ref?: Ref<HTMLInputElement> };
};

export function TextRow({ input, ...props }: TextRowProps) {
  return (
    <FormField required={input?.required} {...props}>
      <input {...input} />
    </FormField>
  );
}

export type SwitchRowProps = Omit<StackProps, "children" | "onChange"> & {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** `label` of Switch is only for screen readers, so the row shows it as well. */
export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
  ...props
}: SwitchRowProps) {
  return (
    <Stack direction="row" align="center" gap="md" paddingX={inset} {...props}>
      <Stack width="fill">
        <Text size="md">{label}</Text>
        {hint != null && (
          <Text size="sm" color="muted">
            {hint}
          </Text>
        )}
      </Stack>
      <Switch label={label} checked={checked} onChange={onChange} />
    </Stack>
  );
}
```

### A responsive split

```tsx
import { Box, Grid, type GridProps } from "@lesomnus/nox";
import type { ReactNode } from "react";

export type SplitViewProps = Omit<GridProps, "columns" | "below"> & {
  sidebar: ReactNode;
  sidebarLabel: string;
  sidebarWidth?: number;
  /** Width of the whole view below which the sidebar goes under the content. */
  stackBelow?: number;
};

export function SplitView({
  sidebar,
  sidebarLabel,
  sidebarWidth = 320,
  stackBelow = 800,
  children,
  ...props
}: SplitViewProps) {
  return (
    <Grid
      columns={["1fr", sidebarWidth]}
      below={{ width: stackBelow, columns: 1 }}
      gap="xl"
      align="start"
      width="fill"
      {...props}
    >
      <Box>{children}</Box>
      <Box role="complementary" aria-label={sidebarLabel}>
        {sidebar}
      </Box>
    </Grid>
  );
}
```

`SplitLayout` is something else: panes that a person resizes.

### An overlay on media

```tsx
import {
  Button,
  Icon,
  Image,
  Layer,
  LayerItem,
  Stack,
  Text,
  type StackProps,
} from "@lesomnus/nox";

export type MediaCardProps = Omit<
  StackProps,
  "title" | "children" | "onPlay"
> & {
  title: string;
  src: string;
  /** Describe the image, or pass "" when the title says it all. */
  alt: string;
  badge?: string;
  onPlay?: () => void;
};

export function MediaCard({
  title,
  src,
  alt,
  badge,
  onPlay,
  ...props
}: MediaCardProps) {
  return (
    <Stack gap="sm" {...props}>
      <Layer>
        <Image
          src={src}
          alt={alt}
          width="fill"
          ratio="16 / 9"
          radius="lg"
          placeholder="raised"
        />
        {badge && (
          <LayerItem
            anchor="top-left"
            x={8}
            y={8}
            maxWidth="calc(100% - 16px)"
            paddingX="sm"
            paddingY={2}
            radius="full"
            background="canvas"
          >
            <Text size="xs" truncate>
              {badge}
            </Text>
          </LayerItem>
        )}
        {onPlay && (
          <LayerItem anchor="center">
            <Button
              type="button"
              variant="solid"
              aria-label={`Play ${title}`}
              onClick={onPlay}
            >
              <Icon name="play" size="lg" />
            </Button>
          </LayerItem>
        )}
      </Layer>
      <Text as="h3" variant="subheading" lines={2}>
        {title}
      </Text>
    </Stack>
  );
}
```

Give text on a picture a background of its own. Nobody knows how light the picture
is.

### Do and do not

| Do                                       | Do not                                                            |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `<Stack direction="row" gap="sm">`       | `<div style={{ display: "flex", gap: 8 }}>`                       |
| `<Stack gap="md" {...props}>`            | `<Stack {...props} gap="md">`, which ignores what the page passes |
| `<Text as="h2" variant="heading">`       | `<h2 style={{ fontSize: 19 }}>`                                   |
| `<Text color="muted">`                   | `<Text style={{ color: "#a0a0a0" }}>`                             |
| `<Stack padding="lg">`                   | A Box with padding around a Stack without anything else           |
| `<PersonRow width="fill" />` on the page | `width={480}` inside PersonRow                                    |

## Working on Nox itself

This part is for the repository, and the package does not contain the files it
names. Storybook has a group for each primitive under **Primitives** and complete
screens under **Screens / Examples**. The **Primitives / Text / Tokens** story shows
the tokens.

Run `npm run dev:studio` in the Nox repository. Set `NOX_SCREEN` to open another
file, such as `apps/studio/fixtures/detail.tsx`. The files in that directory are
ordinary React components without layout styles.

`tooling/catalog` describes the props, slots, app bindings and nesting rules the
editor uses. When you add or rename a prop, update its entry and the
[reference](#reference) above. `npm test` compares both with the TypeScript API,
compiles the samples of this page and names the difference. The package has the
data of the editor as `@lesomnus/nox/catalog.json`, and no component imports it.

CSS container queries are not used for `below` because an element cannot match a
query against itself. They would require another element around the children and
stop the container from hugging its content.
