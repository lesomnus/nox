import type * as Nox from "@lesomnus/nox";
import type { ComponentProps } from "react";
import { define } from "./component";
import {
  choice,
  count,
  flag,
  length,
  on,
  pixels,
  ratio,
  required,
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
const native = {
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
const checkable = {
  checked: { type: "boolean" },
  name: { type: "string" },
  value: { type: "string" },
} as const;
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
const headingLevel = {
  ...choice("h1", "h2", "h3", "h4", "h5", "h6"),
  default: "h2",
} as const;

export const components = {
  Button: define<P<"Button">>()({
    id: "nox.button",
    category: "Controls",
    props: { ...action, ...native, "aria-label": text },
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
    },
    bindings: checkable,
    events: { onChange: { signature: "(event: ChangeEvent) => void" } },
    interactive: true,
    example: "components-checkbox--default",
  }),
  Radio: define<P<"Radio">>()({
    id: "nox.radio",
    category: "Controls",
    props: { "aria-label": text, defaultChecked: flag, disabled: flag },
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
    },
    bindings: { checked: { type: "boolean", required: true } },
    events: {
      onChange: { signature: "(checked: boolean) => void", required: true },
    },
    interactive: true,
    example: "components-switch--default",
  }),
  SegmentedControl: define<P<"SegmentedControl">>()({
    id: "nox.segmented-control",
    category: "Controls",
    props: {
      label: required(text),
      size: { ...choice("default", "compact", "inline"), default: "default" },
      iconOnly: flag,
      disabled: flag,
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
      muted: flag,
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
    omitted: [...nativeOmitted, "variant", "loading", "effect"],
    interactive: true,
    example: "components-datepicker--default",
  }),
  Form: define<P<"Form">>()({
    id: "nox.form",
    category: "Controls",
    props: {
      as: { ...choice("form", "fieldset"), default: "form" },
      columns: { ...count, default: 2 },
    },
    slots: any,
    events: { onSubmit: { signature: "(event: FormEvent) => void" } },
    example: "components-form--default",
  }),
  FormField: define<P<"FormField">>()({
    id: "nox.form-field",
    category: "Controls",
    props: {
      label: required(text),
      htmlFor: text,
      fullWidth: flag,
      required: flag,
    },
    slots: {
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
        required: true,
        min: 1,
      },
    },
    bindings: { dirty: { type: "boolean" } },
    example: "components-form--default",
  }),
  Dialog: define<P<"Dialog">>()({
    id: "nox.dialog",
    category: "Sections",
    props: { dismissible: on, frame: on, anchored: flag },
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
    slots: { children: { ...label, required: true } },
    parents: ["Dialog", "DialogHeader", "DialogBody"],
    example: "components-dialog--default",
  }),
  DialogDescription: define<P<"DialogDescription">>()({
    id: "nox.dialog-description",
    category: "Text",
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
    slots: { children: anything, center: anything, actions: anything },
    example: "layout-pagetoolbar--with-actions",
  }),
  PageSearch: define<P<"PageSearch">>()({
    id: "nox.page-search",
    category: "Controls",
    props: { "aria-label": text, placeholder: text, disabled: flag },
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
    // Corners follow direct children, so nothing else may sit between them.
    slots: { children: { accepts: ["Section", "TableSection"], min: 1 } },
    example: "layout-sectionlayout--default",
  }),
  Section: define<P<"Section">>()({
    id: "nox.section",
    category: "Sections",
    props: {
      "aria-label": text,
      as: { ...choice("section", "button"), default: "section" },
      disabled: flag,
    },
    slots: any,
    events: { onClick: press },
    omitted: [...nativeOmitted, "effect", "loading"],
    example: "layout-sectionlayout--standalone",
  }),
  SectionHeading: define<P<"SectionHeading">>()({
    id: "nox.section-heading",
    category: "Sections",
    props: { titleAs: headingLevel, titleId: text },
    slots: { title: { ...label, required: true }, actions: anything },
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
    props: { "aria-label": text, fillHeight: flag },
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
    props: { "aria-label": text, stickyHeader: on },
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
    slots: { children: { accepts: ["TableCell", "TableHead"] } },
    bindings: { selected: { type: "boolean" } },
    parents: ["TableHeader", "TableBody", "TableFooter", "ResourceTable"],
    example: "components-table--default",
  }),
  TableHead: define<P<"TableHead">>()({
    id: "nox.table-head",
    category: "Data",
    props: { scope: { ...choice("col", "row"), default: "col" } },
    slots: any,
    parents: ["TableRow"],
    example: "components-table--default",
  }),
  TableCell: define<P<"TableCell">>()({
    id: "nox.table-cell",
    category: "Data",
    props: { colSpan: { ...count, default: 1 } },
    slots: any,
    parents: ["TableRow"],
    example: "components-table--default",
  }),
  ResourceTable: define<P<"ResourceTable">>()({
    id: "nox.resource-table",
    category: "Data",
    props: { label: required(text) },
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
      direction: { ...choice("right", "up-right"), default: "right" },
      inactive: flag,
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
    },
    bindings: { value: { type: "number", required: true } },
    omitted: ["sparkleOptions"],
    example: "components-progress--default",
  }),
};
