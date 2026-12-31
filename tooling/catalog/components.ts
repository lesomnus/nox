import type * as Nox from "@lesomnus/nox";
import type { ComponentProps } from "react";
import { define } from "./component";
import {
  bounds,
  choice,
  count,
  flag,
  length,
  looks,
  on,
  pixels,
  placement,
  ratio,
  required,
  size,
  slotText,
  text,
} from "./fields";

type P<K extends keyof typeof Nox> = (typeof Nox)[K] extends React.ElementType
  ? ComponentProps<(typeof Nox)[K]>
  : never;

const any = { children: { accepts: "any" } } as const;
const needed = { children: { accepts: "any", required: true } } as const;
const label = { accepts: ["text", "Text", "Icon", "Skeleton"] } as const;
const anything = { accepts: "any" } as const;
const press = { signature: "(event: MouseEvent) => unknown" } as const;
const effect = { ...choice("sparkle", "none"), default: "sparkle" } as const;
const action = {
  variant: {
    ...choice("default", "solid", "outline", "toolbar"),
    default: "default",
  },
  disabled: flag,
} as const;
/** For a heading elsewhere on the screen. */
const labelled = { "aria-label": text, "aria-labelledby": text } as const;
const submitted = { name: text, value: text } as const;
const native = {
  // Studio writes `button` although it applies without it, so it is no default here: Tidy would take
  // it away again.
  type: choice("button", "submit", "reset"),
  loading: flag,
  effect,
} as const;
const nativeOmitted = [
  "effectOptions",
  "minLoadingDuration",
  "pressTarget",
  "rowAware",
  "decoration",
] as const;
/** What Button takes, for the components whose button has a fixed look. */
const buttonLook = ["danger", "iconOnly", "size"] as const;
const compact = {
  ...choice("default", "compact"),
  default: "default",
} as const;
const checkable = { checked: { type: "boolean" } } as const;
/** The current value of a control. Static until the app connects it. */
const current = required(text);
const scroll = {
  scrollbarLabel: { ...text, default: "Scroll" },
  scrollbarOffset: { ...pixels, signed: true },
  scrollbarSide: { ...choice("left", "right"), default: "right" },
  horizontalScrollbarLabel: { ...text, default: "Scroll horizontally" },
  wheelBehavior: { ...choice("native", "instant"), default: "native" },
  wheelSmoothing: { ...ratio, default: 70 },
} as const;
const scrollOmitted = [
  "viewportClassName",
  "contentClassName",
  "classNames",
] as const;
const scrollBindings = {
  viewportRef: { type: "RefObject<HTMLDivElement>" },
} as const;
const scrollEvents = {
  onScroll: { signature: "(event: UIEvent) => void" },
} as const;
/** The usual ones. Any other emoji can be typed. */
const reactionCounts = {
  rest: count,
  kind: "object",
  fields: Object.fromEntries(
    ["👍", "❤️", "🎉", "😄", "👀", "🚀"].map((emoji) => [emoji, count]),
  ),
} as const;
const emojis = { kind: "list", item: text } as const;
const mine = { type: "string[]" } as const;
const toggled = {
  signature: "(reaction: string) => void",
  required: true,
} as const;
/** Who wrote something, or to whom. */
const person = {
  accepts: ["text", "Text", "Mention", "LinkButton", "Icon", "Skeleton"],
} as const;
const headingLevel = {
  ...choice("h1", "h2", "h3", "h4", "h5", "h6"),
  default: "h2",
} as const;
const level3 = { ...headingLevel, default: "h3" } as const;
const tone = {
  ...choice("neutral", "info", "success", "warning", "danger"),
  default: "neutral",
} as const;
/** Text or a small element at the start or the end of something. */
const facts = {
  accepts: "any",
  suits: ["Text", "Badge", "Avatar", "Icon"],
} as const;
const buttons = { accepts: "any", suits: ["Button", "LinkButton"] } as const;
const row = { label: required(slotText), description: slotText } as const;
const rowSlots = {
  label: { ...label, required: true },
  description: label,
} as const;
/** A FormField that brings its input. */
const fieldProps = {
  label: required(text),
  hint: slotText,
  error: slotText,
  required: flag,
  disabled: flag,
  dirty: flag,
  fullWidth: flag,
  name: text,
  width: size,
  height: size,
  ...bounds,
  ...placement,
} as const;
const fieldSlots = { hint: label, error: label } as const;
const inputRef = { controlRef: { type: "Ref<HTMLInputElement>" } } as const;
const fieldEvents = {
  onValueChange: { signature: "(value: string) => void" },
  onChange: { signature: "(event: ChangeEvent) => void" },
} as const;
const fieldOmitted = ["form", "autoComplete", "autoFocus", "value"] as const;
const written = { value: { type: "string" } } as const;
/** A title that can be a link or a button, which covers everything around it. */
const pressed = { href: text, target: text, disabled: flag } as const;

export const components = {
  Button: define<P<"Button">>()({
    id: "nox.button",
    category: "Controls",
    props: {
      ...action,
      size: { ...choice("default", "compact", "large"), default: "default" },
      danger: looks,
      iconOnly: looks,
      ...native,
      "aria-label": text,
      ...submitted,
    },
    slots: { children: { ...label, required: true } },
    events: { onClick: press },
    omitted: nativeOmitted,
    interactive: true,
    example: "components-button--default",
  }),
  LinkButton: define<P<"LinkButton">>()({
    id: "nox.link-button",
    category: "Navigation",
    props: {
      href: required(text),
      variant: { ...choice("inline", "table"), default: "inline" },
      inactive: flag,
      detail: slotText,
      "aria-label": text,
      target: text,
    },
    slots: {
      children: { ...label, required: true },
      trailing: label,
      icon: label,
      leading: label,
      detail: label,
    },
    events: { onClick: press },
    omitted: ["effect", "effectOptions", "pressTarget", "rowAware"],
    interactive: true,
    example: "components-linkbutton--default",
  }),
  Checkbox: define<P<"Checkbox">>()({
    id: "nox.checkbox",
    category: "Controls",
    props: {
      "aria-label": text,
      defaultChecked: flag,
      disabled: flag,
      indeterminate: flag,
      ...submitted,
      required: flag,
    },
    bindings: checkable,
    events: { onChange: { signature: "(event: ChangeEvent) => void" } },
    interactive: true,
    example: "components-checkbox--default",
  }),
  Radio: define<P<"Radio">>()({
    id: "nox.radio",
    category: "Controls",
    props: {
      "aria-label": text,
      defaultChecked: flag,
      disabled: flag,
      ...submitted,
      required: flag,
    },
    bindings: checkable,
    events: { onChange: { signature: "(event: ChangeEvent) => void" } },
    interactive: true,
    example: "components-radio--default",
  }),
  Switch: define<P<"Switch">>()({
    id: "nox.switch",
    category: "Controls",
    props: {
      label: required(text),
      variant: { ...choice("default", "compact"), default: "default" },
      disabled: flag,
      pending: flag,
      checked: required({ kind: "boolean" }),
    },
    bindings: { checked: { type: "boolean", required: true } },
    events: {
      onChange: { signature: "(checked: boolean) => void", required: true },
    },
    interactive: true,
    // It never submits a form.
    omitted: ["name", "value"],
    example: "components-switch--default",
  }),
  SegmentedControl: define<P<"SegmentedControl">>()({
    id: "nox.segmented-control",
    category: "Controls",
    props: {
      label: required(text),
      size: { ...choice("default", "compact", "inline"), default: "default" },
      iconOnly: looks,
      disabled: flag,
      value: current,
    },
    bindings: {
      value: { type: "string", required: true },
      options: { type: "ValueOption[]", required: true },
    },
    events: {
      onChange: { signature: "(value: string) => void", required: true },
    },
    interactive: true,
    example: "components-segmentedcontrol--default",
  }),
  ValueMenu: define<P<"ValueMenu">>()({
    id: "nox.value-menu",
    category: "Controls",
    props: {
      label: required(text),
      variant: {
        ...choice("default", "compact", "section"),
        default: "default",
      },
      display: text,
      muted: looks,
      disabled: flag,
      disabledReason: text,
      searchable: flag,
      hideSelected: flag,
      minMenuWidth: { ...pixels, default: 140 },
      columns: { ...count, default: 1 },
      reserveDescriptionSpace: flag,
      alignItemWithTrigger: flag,
      awaitAction: flag,
      filterOptions: on,
      value: current,
      searchError: text,
      emptyMessage: text,
      dirty: flag,
      searchLoading: flag,
      name: text,
    },
    slots: { header: anything, footer: anything, valueIcon: label },
    bindings: {
      value: { type: "string", required: true },
      options: { type: "ValueOption[]" },
      groups: { type: "ValueOptionGroup[]" },
      renderLabel: { type: "(option: ValueOption) => ReactNode" },
      dirty: { type: "boolean" },
      searchLoading: { type: "boolean" },
      searchError: { type: "string" },
    },
    events: {
      choose: { signature: "(value: string) => unknown", required: true },
      onQueryChange: { signature: "(query: string) => void" },
    },
    omitted: ["scrollbarSide", "scrollbarOffset", "menuClassName"],
    interactive: true,
    example: "components-valuemenu--default",
  }),
  DatePicker: define<P<"DatePicker">>()({
    id: "nox.date-picker",
    category: "Controls",
    props: {
      label: required(text),
      placeholder: text,
      mode: { ...choice("single", "multiple", "range"), default: "single" },
      min: text,
      max: text,
      locale: text,
      clearable: flag,
      readOnly: flag,
      disabled: flag,
      closeOnSelect: { kind: "boolean" },
      awaitAction: flag,
      name: text,
      value: text,
      defaultValue: text,
      weekStartsOn: { kind: "number", unit: "count", min: 0 },
    },
    bindings: {
      value: { type: "string | string[] | DatePickerRange | null" },
      defaultValue: { type: "string | string[] | DatePickerRange | null" },
      name: { type: "string" },
      weekStartsOn: { type: "0 | 1 | 2 | 3 | 4 | 5 | 6" },
      isDateDisabled: { type: "(date: string) => boolean" },
      getDateInfo: { type: "(date: string) => DatePickerDateInfo | null" },
      formatDate: { type: "(date: string) => string" },
      getSelectionDates: { type: "DatePickerSelectionResolver" },
    },
    events: {
      onChange: { signature: "(value: selection for the mode) => unknown" },
    },
    omitted: [...nativeOmitted, ...buttonLook, "variant", "loading", "effect"],
    interactive: true,
    example: "components-datepicker--default",
  }),
  Form: define<P<"Form">>()({
    id: "nox.form",
    category: "Controls",
    props: {
      as: { ...choice("form", "fieldset"), default: "form" },
      columns: { ...count, default: 2 },
      name: text,
      action: text,
      method: text,
      disabled: flag,
    },
    slots: any,
    events: { onSubmit: { signature: "(event: FormEvent) => void" } },
    controls: true,
    example: "components-form--default",
  }),
  FormField: define<P<"FormField">>()({
    id: "nox.form-field",
    category: "Controls",
    props: {
      label: required(text),
      htmlFor: text,
      width: size,
      height: size,
      fullWidth: flag,
      required: flag,
      dirty: flag,
      hint: slotText,
      error: slotText,
      ...bounds,
      ...placement,
    },
    slots: {
      hint: label,
      error: label,
      children: {
        accepts: [
          "input",
          "textarea",
          "select",
          "text",
          "Text",
          "Checkbox",
          "Radio",
          "Switch",
          "SegmentedControl",
          "ValueMenu",
          "DatePicker",
          "Stack",
          "Box",
        ],
        suits: [
          "input",
          "textarea",
          "select",
          "ValueMenu",
          "DatePicker",
          "Checkbox",
          "Switch",
          "SegmentedControl",
          "Radio",
        ],
        required: true,
        min: 1,
      },
    },
    bindings: { dirty: { type: "boolean" } },
    controls: true,
    example: "components-form--default",
  }),
  Dialog: define<P<"Dialog">>()({
    id: "nox.dialog",
    category: "Sections",
    props: {
      dismissible: on,
      frame: on,
      anchored: flag,
      width: length,
      ...labelled,
      open: required({ kind: "boolean" }),
    },
    slots: {
      children: { ...anything, required: true },
      decoration: anything,
    },
    bindings: {
      open: { type: "boolean", required: true },
      initialFocus: { type: "RefObject<HTMLElement>" },
    },
    events: {
      onClose: { signature: "() => void", required: true },
      onClosed: { signature: "() => void" },
    },
    controls: true,
    example: "components-dialog--default",
  }),
  DialogHeader: define<P<"DialogHeader">>()({
    id: "nox.dialog-header",
    category: "Sections",
    slots: any,
    parents: ["Dialog"],
    example: "components-dialog--default",
  }),
  DialogTitle: define<P<"DialogTitle">>()({
    id: "nox.dialog-title",
    category: "Text",
    props: { id: text },
    slots: { children: { ...label, required: true } },
    parents: ["Dialog", "DialogHeader", "DialogBody"],
    example: "components-dialog--default",
  }),
  DialogDescription: define<P<"DialogDescription">>()({
    id: "nox.dialog-description",
    category: "Text",
    props: { id: text },
    slots: { children: { ...label, required: true } },
    parents: ["Dialog", "DialogHeader", "DialogBody"],
    example: "components-dialog--default",
  }),
  DialogBody: define<P<"DialogBody">>()({
    id: "nox.dialog-body",
    category: "Sections",
    slots: any,
    parents: ["Dialog"],
    example: "components-dialog--default",
  }),
  DialogFooter: define<P<"DialogFooter">>()({
    id: "nox.dialog-footer",
    category: "Sections",
    slots: any,
    parents: ["Dialog"],
    example: "components-dialog--default",
  }),
  Drawer: define<P<"Drawer">>()({
    id: "nox.drawer",
    category: "Sections",
    props: {
      side: { ...choice("left", "right", "top", "bottom"), default: "right" },
      presentation: { ...choice("drawer", "page-sheet"), default: "drawer" },
      width: length,
      height: length,
      align: choice("start", "center", "end"),
      inset: length,
      modal: on,
      dismissible: on,
      restoreFocus: on,
      ...labelled,
      open: required({ kind: "boolean" }),
      activePanel: text,
    },
    slots: { children: { ...anything, required: true } },
    bindings: {
      open: { type: "boolean", required: true },
      container: { type: "HTMLElement | null" },
      panels: { type: "DrawerPanel[]" },
      activePanel: { type: "string" },
      initialFocus: { type: "RefObject<HTMLElement>" },
    },
    events: {
      onClose: { signature: "() => void", required: true },
      onClosed: { signature: "() => void" },
    },
    omitted: ["classNames"],
    controls: true,
    example: "components-drawer--default",
  }),
  Tabs: define<P<"Tabs">>()({
    id: "nox.tabs",
    category: "Navigation",
    props: {
      "aria-label": text,
      orientation: {
        ...choice("horizontal", "vertical"),
        default: "horizontal",
      },
      effect,
      value: current,
      prefix: text,
      panelId: text,
    },
    bindings: {
      items: { type: "TabItem[]", required: true },
      value: { type: "string", required: true },
      prefix: { type: "string" },
      panelId: { type: "string" },
    },
    events: {
      onValueChange: { signature: "(value: string) => void", required: true },
    },
    interactive: true,
    example: "components-tabs--default",
  }),
  AppShell: define<P<"AppShell">>()({
    id: "nox.app-shell",
    category: "Navigation",
    slots: {
      navigation: anything,
      children: { ...anything, required: true, max: 1 },
    },
    example: "layout-resource-pages--list",
  }),
  PageToolbar: define<P<"PageToolbar">>()({
    id: "nox.page-toolbar",
    category: "Navigation",
    slots: {
      children: anything,
      center: { ...anything, suits: ["PageSearch"] },
      actions: { ...anything, suits: ["Button"] },
    },
    example: "layout-pagetoolbar--with-actions",
  }),
  PageSearch: define<P<"PageSearch">>()({
    id: "nox.page-search",
    category: "Controls",
    props: {
      "aria-label": text,
      placeholder: text,
      disabled: flag,
      value: text,
      defaultValue: text,
      name: text,
      readOnly: flag,
      required: flag,
    },
    bindings: { value: { type: "string" }, defaultValue: { type: "string" } },
    events: { onChange: { signature: "(event: ChangeEvent) => void" } },
    interactive: true,
    example: "layout-resource-pages--list",
  }),
  ListPage: define<P<"ListPage">>()({
    id: "nox.list-page",
    category: "Navigation",
    slots: {
      toolbar: { accepts: ["PageToolbar"], max: 1 },
      children: { ...anything, required: true },
    },
    example: "layout-resource-pages--list",
  }),
  DetailPage: define<P<"DetailPage">>()({
    id: "nox.detail-page",
    category: "Navigation",
    props: { scrollbarLabel: text },
    slots: {
      toolbar: { accepts: ["PageToolbar"], max: 1 },
      children: { ...anything, required: true },
    },
    example: "layout-resource-pages--detail",
  }),
  SectionLayout: define<P<"SectionLayout">>()({
    id: "nox.section-layout",
    category: "Sections",
    props: {
      maxWidth: length,
      align: { ...choice("start", "center"), default: "center" },
    },
    slots: any,
    example: "layout-sectionlayout--default",
  }),
  SectionGroup: define<P<"SectionGroup">>()({
    id: "nox.section-group",
    category: "Sections",
    props: {
      // Without it the sections are one below the other. Other tracks than `fr` throw.
      columns: { ...count, fractions: true },
      collapseAt: pixels,
      reverseOnCollapse: flag,
    },
    // Corners follow direct children, so nothing else may sit between them.
    slots: {
      children: {
        accepts: ["Section", "TableSection", "SectionColumn", "SectionGroup"],
        suits: ["Section", "TableSection"],
        min: 1,
      },
    },
    example: "layout-sectionlayout--default",
  }),
  SectionColumn: define<P<"SectionColumn">>()({
    id: "nox.section-column",
    category: "Sections",
    // The corners follow direct children here as well.
    slots: {
      children: {
        accepts: ["Section", "TableSection", "SectionGroup"],
        min: 1,
      },
    },
    // It is one cell of the columns there.
    parents: ["SectionGroup"],
    example: "layout-sectionlayout--responsive-columns",
  }),
  Section: define<P<"Section">>()({
    id: "nox.section",
    category: "Sections",
    props: {
      "aria-label": text,
      as: { ...choice("section", "button"), default: "section" },
      disabled: flag,
      "aria-labelledby": text,
    },
    slots: any,
    events: { onClick: press },
    omitted: [
      ...nativeOmitted,
      ...buttonLook,
      "effect",
      "loading",
      "name",
      "value",
    ],
    example: "layout-sectionlayout--standalone",
  }),
  SectionHeading: define<P<"SectionHeading">>()({
    id: "nox.section-heading",
    category: "Sections",
    props: {
      title: required(slotText),
      titleAs: headingLevel,
      titleId: text,
    },
    slots: {
      title: { ...label, required: true },
      actions: { ...anything, suits: ["Button"] },
    },
    parents: ["Section", "TableSection"],
    example: "layout-sectionlayout--headings",
  }),
  SectionScrollArea: define<P<"SectionScrollArea">>()({
    id: "nox.section-scroll-area",
    category: "Sections",
    props: { ...scroll, horizontalScrollbar: flag },
    slots: needed,
    bindings: scrollBindings,
    events: scrollEvents,
    omitted: scrollOmitted,
    parents: ["Section"],
    example: "layout-sectionlayout--bounded-sections",
  }),
  TableSection: define<P<"TableSection">>()({
    id: "nox.table-section",
    category: "Data",
    props: { "aria-label": text, fillHeight: flag, "aria-labelledby": text },
    slots: {
      children: { accepts: ["SectionHeading", "TableScrollArea", "Table"] },
    },
    omitted: ["as"],
    example: "components-table--filled-section",
  }),
  TableScrollArea: define<P<"TableScrollArea">>()({
    id: "nox.table-scroll-area",
    category: "Data",
    props: { ...scroll, horizontalScrollbar: on },
    slots: { children: { accepts: ["Table"], required: true, max: 1 } },
    bindings: scrollBindings,
    events: scrollEvents,
    omitted: scrollOmitted,
    example: "components-table--scrolling",
  }),
  Table: define<P<"Table">>()({
    id: "nox.table",
    category: "Data",
    props: { "aria-label": text, stickyHeader: on, "aria-labelledby": text },
    slots: {
      children: {
        accepts: [
          "TableCaption",
          "TableHeader",
          "TableBody",
          "TableFooter",
          "colgroup",
        ],
        required: true,
      },
    },
    example: "components-table--default",
  }),
  TableCaption: define<P<"TableCaption">>()({
    id: "nox.table-caption",
    category: "Data",
    slots: { children: label },
    parents: ["Table"],
    example: "components-table--default",
  }),
  TableHeader: define<P<"TableHeader">>()({
    id: "nox.table-header",
    category: "Data",
    slots: { children: { accepts: ["TableRow"] } },
    parents: ["Table"],
    example: "components-table--default",
  }),
  TableBody: define<P<"TableBody">>()({
    id: "nox.table-body",
    category: "Data",
    slots: { children: { accepts: ["TableRow"] } },
    parents: ["Table"],
    example: "components-table--default",
  }),
  TableFooter: define<P<"TableFooter">>()({
    id: "nox.table-footer",
    category: "Data",
    slots: { children: { accepts: ["TableRow"] } },
    parents: ["Table"],
    example: "components-table--default",
  }),
  TableRow: define<P<"TableRow">>()({
    id: "nox.table-row",
    category: "Data",
    props: { selected: flag },
    slots: { children: { accepts: ["TableCell", "TableHead"] } },
    bindings: { selected: { type: "boolean" } },
    parents: ["TableHeader", "TableBody", "TableFooter", "ResourceTable"],
    example: "components-table--default",
  }),
  TableHead: define<P<"TableHead">>()({
    id: "nox.table-head",
    category: "Data",
    props: {
      scope: { ...choice("col", "row"), default: "col" },
      colSpan: { ...count, default: 1 },
      rowSpan: { ...count, default: 1 },
    },
    slots: any,
    parents: ["TableRow"],
    example: "components-table--default",
  }),
  TableCell: define<P<"TableCell">>()({
    id: "nox.table-cell",
    category: "Data",
    props: {
      colSpan: { ...count, default: 1 },
      rowSpan: { ...count, default: 1 },
    },
    slots: any,
    parents: ["TableRow"],
    example: "components-table--default",
  }),
  ResourceTable: define<P<"ResourceTable">>()({
    id: "nox.resource-table",
    category: "Data",
    props: {
      label: required(text),
      empty: slotText,
      error: slotText,
      pending: flag,
    },
    slots: {
      children: { accepts: ["TableRow"] },
      empty: anything,
      error: anything,
    },
    bindings: {
      columns: { type: "ResourceColumn[]", required: true },
      pending: { type: "boolean" },
    },
    events: {
      onRetry: { signature: "() => void" },
      onMore: { signature: "() => void" },
    },
    example: "layout-resource-pages--list",
  }),
  ResourceLink: define<P<"ResourceLink">>()({
    id: "nox.resource-link",
    category: "Data",
    props: {
      href: required(text),
      direction: {
        ...choice("right", "up-right"),
        default: "right",
        look: true,
      },
      inactive: flag,
      detail: slotText,
      "aria-label": text,
      target: text,
    },
    slots: {
      children: { ...label, required: true },
      detail: label,
      icon: label,
      leading: label,
      trailing: label,
    },
    events: { onClick: press },
    omitted: ["effect", "effectOptions", "pressTarget", "rowAware"],
    interactive: true,
    example: "layout-resource-pages--list",
  }),
  ScrollArea: define<P<"ScrollArea">>()({
    id: "nox.scroll-area",
    category: "Layout",
    props: { ...scroll, horizontalScrollbar: flag },
    slots: needed,
    bindings: scrollBindings,
    events: scrollEvents,
    omitted: scrollOmitted,
    example: "layout-scrollarea--long-list",
  }),
  SplitLayout: define<P<"SplitLayout">>()({
    id: "nox.split-layout",
    category: "Layout",
    props: { separatorLabel: text, junctionLabel: text },
    bindings: {
      node: { type: "SplitNode", required: true },
      renderPane: { type: "(id: string) => ReactNode", required: true },
    },
    events: {
      onChange: { signature: "(node: SplitNode) => void" },
      onResize: { signature: "(id: string, ratio: number) => void" },
    },
    example: "layout-splitlayout--nested",
  }),
  Skeleton: define<P<"Skeleton">>()({
    id: "nox.skeleton",
    category: "Data",
    props: {
      variant: { ...choice("text", "rect", "circle"), default: "text" },
      width: length,
      height: length,
      animated: on,
    },
    omitted: ["sparkleOptions"],
    example: "components-skeleton--default",
  }),
  Progress: define<P<"Progress">>()({
    id: "nox.progress",
    category: "Data",
    props: {
      "aria-label": text,
      variant: { ...choice("default", "bordered"), default: "default" },
      animated: on,
      max: { ...ratio, default: 100 },
      value: required(ratio),
    },
    bindings: { value: { type: "number", required: true } },
    omitted: ["sparkleOptions"],
    example: "components-progress--default",
  }),
  Avatar: define<P<"Avatar">>()({
    id: "nox.avatar",
    category: "Media",
    props: {
      name: required(text),
      src: text,
      size: { ...pixels, default: 32 },
    },
    example: "components-avatar--initial",
  }),
  // It has no look of its own, and moves only when code of the app starts a transition. So it is
  // there for whoever looks for it, without a preset and without a common word that leads to it.
  PageTransition: define<P<"PageTransition">>()({
    id: "nox.page-transition",
    category: "Navigation",
    props: { name: { ...text, default: "content" } },
    slots: any,
    // Another container is a component, which only code can name.
    omitted: ["as"],
    example: "components-pagetransition--state-navigation",
  }),
  Comment: define<P<"Comment">>()({
    id: "nox.comment",
    category: "Discussion",
    props: {
      author: required(slotText),
      replyTo: slotText,
      metadata: slotText,
      "aria-label": text,
    },
    slots: {
      children: anything,
      author: { ...person, required: true },
      replyTo: person,
      avatar: { ...anything, suits: ["Avatar"] },
      metadata: anything,
      actions: { ...anything, suits: ["CommentActions"] },
      reactions: { ...anything, suits: ["CommentReactions"] },
    },
    example: "components-comment--discussion",
  }),
  CommentActions: define<P<"CommentActions">>()({
    id: "nox.comment-actions",
    category: "Discussion",
    props: { "aria-label": text },
    slots: any,
    // It appears while the pointer is over the comment around it, in a corner of that.
    parents: ["Comment"],
    controls: true,
    example: "components-comment--discussion",
  }),
  CommentReactions: define<P<"CommentReactions">>()({
    id: "nox.comment-reactions",
    category: "Discussion",
    props: {
      reactions: required(reactionCounts),
      myReactions: emojis,
      disabled: flag,
    },
    bindings: {
      reactions: { type: "Record<string, number>", required: true },
      myReactions: mine,
      disabled: {
        type: "boolean | (reaction: string, selected: boolean) => boolean",
      },
    },
    events: { onToggle: toggled },
    controls: true,
    example: "components-comment--discussion",
  }),
  ReactionPicker: define<P<"ReactionPicker">>()({
    id: "nox.reaction-picker",
    category: "Discussion",
    props: {
      choices: required(emojis),
      myReactions: emojis,
      ...action,
      effect,
      loading: flag,
      "aria-label": text,
    },
    slots: { children: label },
    bindings: {
      choices: { type: "string[]", required: true },
      myReactions: mine,
    },
    events: { onToggle: toggled },
    omitted: [...nativeOmitted, ...buttonLook, "type", "name", "value"],
    interactive: true,
    example: "components-comment--discussion",
  }),
  CommentThread: define<P<"CommentThread">>()({
    id: "nox.comment-thread",
    category: "Discussion",
    props: {
      count: required({ ...count, min: 0 }),
      expanded: required({ kind: "boolean" }),
    },
    slots: {
      children: { ...anything, suits: ["Comment", "CommentDateDivider"] },
    },
    bindings: {
      count: { type: "number", required: true },
      expanded: { type: "boolean", required: true },
    },
    events: {
      onExpandedChange: {
        signature: "(expanded: boolean) => void",
        required: true,
      },
    },
    controls: true,
    example: "components-comment--discussion",
  }),
  CommentDateDivider: define<P<"CommentDateDivider">>()({
    id: "nox.comment-date-divider",
    category: "Discussion",
    props: { value: current, previous: text, locale: text },
    slots: { children: label },
    bindings: {
      value: { type: "Date | string | number", required: true },
      previous: { type: "Date | string | number" },
    },
    example: "components-comment--discussion",
  }),
  Mention: define<P<"Mention">>()({
    id: "nox.mention",
    category: "Discussion",
    slots: { children: { ...label, required: true } },
    example: "components-comment--discussion",
  }),
  CommentComposer: define<P<"CommentComposer">>()({
    id: "nox.comment-composer",
    category: "Discussion",
    props: {
      label: required(text),
      submitLabel: required(text),
      status: slotText,
      busy: flag,
      disabled: flag,
      submitDisabled: flag,
      value: current,
    },
    slots: {
      toolbar: { ...anything, suits: ["CommentFormatToolbar"] },
      status: anything,
      submitIcon: label,
      suggestions: anything,
    },
    bindings: {
      value: { type: "string", required: true },
      busy: { type: "boolean" },
      inputProps: { type: 'ComponentProps<"textarea">' },
      decorate: { type: "(value: string) => DocumentFragment | undefined" },
    },
    events: {
      onChange: { signature: "(event: ChangeEvent) => void", required: true },
      onSubmit: { signature: "(value: string) => void", required: true },
      onCancel: { signature: "() => void" },
    },
    // It hands its text to the app and never submits by itself.
    omitted: ["name", "action", "method"],
    controls: true,
    example: "components-comment--discussion",
  }),
  CommentFormatToolbar: define<P<"CommentFormatToolbar">>()({
    id: "nox.comment-format-toolbar",
    category: "Discussion",
    props: {
      "aria-label": text,
      items: required({
        kind: "list",
        item: {
          kind: "object",
          fields: {
            label: required(text),
            icon: required(slotText),
            value: required(text),
          },
        },
      }),
      disabled: flag,
    },
    bindings: {
      items: { type: "{ value, label, icon }[]", required: true },
    },
    events: {
      onSelect: { signature: "(value: string) => void", required: true },
    },
    controls: true,
    example: "components-comment--discussion",
  }),
  Badge: define<P<"Badge">>()({
    id: "nox.badge",
    category: "Data",
    props: {
      tone,
      size: { ...choice("xs", "sm", "md"), default: "sm" },
      dot: looks,
    },
    slots: { children: { ...label, required: true }, icon: label },
    example: "components-badge--default",
  }),
  Stat: define<P<"Stat">>()({
    id: "nox.stat",
    category: "Data",
    props: {
      label: required(slotText),
      value: slotText,
      unit: slotText,
      delta: slotText,
      direction: choice("up", "down"),
      tone,
      description: slotText,
      pending: flag,
      variant: { ...choice("plain", "tile"), default: "plain", look: true },
      href: text,
      target: text,
      pressed: flag,
    },
    slots: {
      label: { ...label, required: true },
      value: label,
      unit: label,
      delta: label,
      description: label,
      trailing: facts,
    },
    bindings: { value: { type: "ReactNode" }, pending: { type: "boolean" } },
    events: { onClick: press },
    omitted: ["rel"],
    example: "components-stat--cards",
  }),
  EmptyState: define<P<"EmptyState">>()({
    id: "nox.empty-state",
    category: "Data",
    props: {
      title: required(slotText),
      titleAs: {
        ...choice("h1", "h2", "h3", "h4", "h5", "h6", "p"),
        default: "h3",
      },
      description: slotText,
      size: { ...choice("default", "compact"), default: "default" },
    },
    slots: {
      title: { ...label, required: true },
      description: anything,
      icon: { ...anything, suits: ["Icon", "Image"] },
      actions: buttons,
    },
    example: "components-emptystate--default",
  }),
  Alert: define<P<"Alert">>()({
    id: "nox.alert",
    category: "Data",
    props: {
      tone: {
        ...choice("neutral", "info", "success", "warning", "danger"),
        default: "info",
      },
      title: slotText,
      dismissLabel: { ...text, default: "Dismiss" },
    },
    slots: {
      children: anything,
      title: label,
      icon: { ...anything, suits: ["Icon"] },
      actions: buttons,
    },
    events: { onDismiss: { signature: "() => void" } },
    example: "components-alert--tones",
  }),
  List: define<P<"List">>()({
    id: "nox.list",
    category: "Data",
    props: {
      size: { ...choice("default", "compact"), default: "default" },
      dividers: looks,
      pending: flag,
      empty: slotText,
      error: slotText,
      ...labelled,
    },
    slots: {
      children: { accepts: ["ListItem"], suits: ["ListItem"] },
      empty: { ...anything, suits: ["EmptyState"] },
      error: label,
    },
    bindings: { pending: { type: "boolean" }, error: { type: "ReactNode" } },
    // Which rows are chosen is state of the app, and the type wants them only with the handler.
    omitted: ["selection", "value"],
    events: {
      onValueChange: { signature: "(value) => void" },
      onRetry: { signature: "() => void" },
    },
    example: "components-list--plain",
  }),
  Tree: define<P<"Tree">>()({
    id: "nox.tree",
    category: "Data",
    props: {
      size: compact,
      defaultExpanded: choice("all"),
      ...labelled,
    },
    slots: { children: { accepts: ["TreeItem"], suits: ["TreeItem"] } },
    bindings: {
      expanded: { type: "string[]" },
      defaultExpanded: { type: 'string[] | "all"' },
    },
    // Which item is chosen is state of the app.
    omitted: ["value"],
    events: {
      onValueChange: { signature: "(value: string) => void" },
      onExpandedChange: {
        signature: "(value: string, expanded: boolean) => void",
      },
    },
    example: "components-tree--default",
  }),
  TreeItem: define<P<"TreeItem">>()({
    id: "nox.tree-item",
    category: "Data",
    props: {
      value: required(text),
      title: required(slotText),
      description: slotText,
      ...pressed,
    },
    slots: {
      title: { ...label, required: true },
      description: label,
      leading: { ...anything, suits: ["Icon"] },
      trailing: facts,
      children: { accepts: ["TreeItem"], suits: ["TreeItem"] },
    },
    events: { onClick: press },
    omitted: ["rel"],
    parents: ["Tree", "TreeItem"],
    example: "components-tree--links",
  }),
  ListItem: define<P<"ListItem">>()({
    id: "nox.list-item",
    category: "Data",
    props: {
      title: required(slotText),
      description: slotText,
      metadata: slotText,
      truncate: { ...on, look: true },
      ...pressed,
      value: text,
    },
    slots: {
      title: { ...label, required: true },
      description: label,
      leading: { ...anything, suits: ["Avatar", "Icon", "Image"] },
      metadata: facts,
      trailing: facts,
      actions: buttons,
    },
    events: { onClick: press },
    omitted: ["rel"],
    parents: ["List"],
    example: "components-list--links",
  }),
  MediaCard: define<P<"MediaCard">>()({
    id: "nox.media-card",
    category: "Media",
    props: {
      title: required(slotText),
      titleAs: level3,
      src: text,
      alt: text,
      ratio: {
        ...ratio,
        css: true,
        syntax: "ratio",
        default: "16 / 9",
      },
      description: slotText,
      metadata: slotText,
      ...pressed,
    },
    slots: {
      title: { ...label, required: true },
      media: { ...anything, suits: ["Image"] },
      topStart: { ...anything, suits: ["Badge"] },
      topEnd: { ...anything, suits: ["Badge"] },
      center: buttons,
      description: anything,
      metadata: facts,
      actions: buttons,
    },
    bindings: { src: { type: "string" } },
    events: { onClick: press },
    omitted: ["rel"],
    example: "components-mediacard--pressable",
  }),
  PageHeader: define<P<"PageHeader">>()({
    id: "nox.page-header",
    category: "Sections",
    props: {
      title: required(slotText),
      titleAs: { ...headingLevel, default: "h1" },
      titleId: text,
      description: slotText,
      metadata: slotText,
      collapseAt: { ...pixels, default: 480 },
    },
    slots: {
      title: { ...label, required: true },
      description: anything,
      breadcrumb: { ...anything, suits: ["LinkButton"] },
      leading: { ...anything, suits: ["Button", "Avatar"] },
      actions: buttons,
      metadata: facts,
      tabs: { ...anything, suits: ["Tabs"] },
    },
    example: "components-pageheader--default",
  }),
  SwitchField: define<P<"SwitchField">>()({
    id: "nox.switch-field",
    category: "Controls",
    props: {
      ...row,
      variant: { ...choice("default", "compact"), default: "default" },
      disabled: flag,
      pending: flag,
      checked: required({ kind: "boolean" }),
    },
    slots: rowSlots,
    bindings: {
      checked: { type: "boolean", required: true },
      controlRef: { type: "Ref<HTMLButtonElement>" },
    },
    events: {
      onChange: { signature: "(checked: boolean) => void", required: true },
    },
    controls: true,
    example: "components-controlfield--switches",
  }),
  CheckboxField: define<P<"CheckboxField">>()({
    id: "nox.checkbox-field",
    category: "Controls",
    props: {
      ...row,
      defaultChecked: flag,
      disabled: flag,
      indeterminate: flag,
      ...submitted,
      required: flag,
      form: text,
    },
    slots: rowSlots,
    bindings: {
      ...checkable,
      controlRef: { type: "Ref<HTMLInputElement>" },
    },
    events: { onChange: { signature: "(event: ChangeEvent) => void" } },
    controls: true,
    example: "components-controlfield--checkboxes",
  }),
  SettingSection: define<P<"SettingSection">>()({
    id: "nox.setting-section",
    category: "Sections",
    props: {
      title: required(slotText),
      titleAs: headingLevel,
      description: slotText,
      collapseAt: { ...pixels, default: 640 },
      ...labelled,
    },
    slots: {
      children: { ...anything, suits: ["FormField", "SwitchField"] },
      title: { ...label, required: true },
      description: anything,
    },
    example: "components-settingsection--default",
  }),
  DangerZone: define<P<"DangerZone">>()({
    id: "nox.danger-zone",
    category: "Sections",
    props: {
      title: required(slotText),
      titleAs: headingLevel,
      description: slotText,
      ...labelled,
    },
    slots: {
      children: { ...anything, suits: ["DangerZoneRow"] },
      title: { ...label, required: true },
      description: anything,
    },
    example: "components-dangerzone--default",
  }),
  DangerZoneRow: define<P<"DangerZoneRow">>()({
    id: "nox.danger-zone-row",
    category: "Sections",
    props: row,
    slots: {
      ...rowSlots,
      description: anything,
      action: buttons,
    },
    parents: ["DangerZone"],
    example: "components-dangerzone--default",
  }),
  Pagination: define<P<"Pagination">>()({
    id: "nox.pagination",
    category: "Navigation",
    props: {
      page: required(count),
      pages: count,
      hasNext: flag,
      numbers: looks,
      disabled: flag,
      previousLabel: slotText,
      nextLabel: slotText,
      ...labelled,
    },
    slots: { previousLabel: label, nextLabel: label },
    bindings: {
      page: { type: "number", required: true },
      pages: { type: "number" },
      hasNext: { type: "boolean" },
    },
    events: {
      onPageChange: { signature: "(page: number) => void", required: true },
    },
    interactive: true,
    example: "components-pagination--default",
  }),
  Breadcrumbs: define<P<"Breadcrumbs">>()({
    id: "nox.breadcrumbs",
    category: "Navigation",
    props: labelled,
    slots: { children: { accepts: ["Breadcrumb"], suits: ["Breadcrumb"] } },
    example: "components-breadcrumbs--default",
  }),
  Breadcrumb: define<P<"Breadcrumb">>()({
    id: "nox.breadcrumb",
    category: "Navigation",
    props: { href: text, target: text },
    slots: { children: { ...label, required: true } },
    events: { onClick: press },
    omitted: ["rel", "value"],
    parents: ["Breadcrumbs"],
    example: "components-breadcrumbs--default",
  }),
  Meter: define<P<"Meter">>()({
    id: "nox.meter",
    category: "Data",
    props: {
      label: required(slotText),
      value: required(ratio),
      max: { ...ratio, default: 100 },
      valueText: text,
      tone,
      description: slotText,
    },
    slots: { label: { ...label, required: true }, description: label },
    bindings: { value: { type: "number", required: true } },
    example: "components-meter--default",
  }),
  BarList: define<P<"BarList">>()({
    id: "nox.bar-list",
    category: "Data",
    props: {
      items: required({
        kind: "list",
        item: {
          kind: "object",
          fields: {
            label: required(text),
            value: required(ratio),
            valueText: text,
            tone,
            href: text,
          },
        },
      }),
      max: ratio,
      ...labelled,
    },
    bindings: { items: { type: "BarListItem[]", required: true } },
    example: "components-meter--bars",
  }),
  NumberField: define<P<"NumberField">>()({
    id: "nox.number-field",
    category: "Controls",
    props: {
      ...fieldProps,
      min: { ...ratio, signed: true },
      max: { ...ratio, signed: true },
      step: { ...ratio, default: 1 },
      unit: slotText,
      stepper: looks,
      readOnly: flag,
      placeholder: text,
      defaultValue: text,
    },
    slots: { ...fieldSlots, unit: label },
    bindings: { ...written, ...inputRef },
    events: fieldEvents,
    omitted: fieldOmitted,
    controls: true,
    example: "components-numberfield--default",
  }),
  DateField: define<P<"DateField">>()({
    id: "nox.date-field",
    category: "Controls",
    props: {
      ...fieldProps,
      min: text,
      max: text,
      readOnly: flag,
      defaultValue: text,
    },
    slots: fieldSlots,
    bindings: { ...written, ...inputRef },
    events: fieldEvents,
    omitted: fieldOmitted,
    controls: true,
    example: "components-datefield--default",
  }),
  TimeField: define<P<"TimeField">>()({
    id: "nox.time-field",
    category: "Controls",
    props: {
      ...fieldProps,
      min: text,
      max: text,
      step: count,
      readOnly: flag,
      defaultValue: text,
    },
    slots: fieldSlots,
    bindings: { ...written, ...inputRef },
    events: fieldEvents,
    omitted: fieldOmitted,
    controls: true,
    example: "components-datefield--default",
  }),
  DateTimeField: define<P<"DateTimeField">>()({
    id: "nox.date-time-field",
    category: "Controls",
    props: {
      ...fieldProps,
      min: text,
      max: text,
      step: count,
      readOnly: flag,
      defaultValue: text,
    },
    slots: fieldSlots,
    bindings: { ...written, ...inputRef },
    events: fieldEvents,
    omitted: fieldOmitted,
    controls: true,
    example: "components-datefield--default",
  }),
  FileField: define<P<"FileField">>()({
    id: "nox.file-field",
    category: "Controls",
    props: {
      ...fieldProps,
      accept: text,
      multiple: flag,
      dropArea: looks,
      chooseLabel: text,
    },
    slots: fieldSlots,
    bindings: { files: { type: "File[]" }, ...inputRef },
    events: { onFilesChange: { signature: "(files: File[]) => void" } },
    omitted: ["form", "autoFocus", "capture"],
    controls: true,
    example: "components-filefield--default",
  }),
};
