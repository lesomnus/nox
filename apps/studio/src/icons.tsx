import type { ReactNode } from "react";

// Drawn on the same 16 px grid and stroke as @lesomnus/nox/icons.
const paths = {
  corners: (
    <path d="M3 6V5a2 2 0 0 1 2-2h1M10 3h1a2 2 0 0 1 2 2v1M13 10v1a2 2 0 0 1-2 2h-1M6 13H5a2 2 0 0 1-2-2v-1" />
  ),
  corner: <path d="M3.5 12.5V8a4.5 4.5 0 0 1 4.5-4.5h4.5" />,
  Stack: <path d="M3 3.5h10v3.5H3zM3 9h10v3.5H3z" />,
  StackRow: <path d="M3.5 3v10H7V3zM9 3v10h3.5V3z" />,
  Box: <rect x="3" y="3" width="10" height="10" rx="1.5" />,
  Section: <path d="M3 3h10v10H3zM3 6.5h10" />,
  Grid: <path d="M3 3h10v10H3zM8 3v10M3 8h10" />,
  GridItem: (
    <>
      <path d="M3 3h10v10H3zM8 3v10M3 8h10" opacity=".35" />
      <path d="M3 3h5v5H3z" />
    </>
  ),
  Text: <path d="M3.5 5V3.5h9V5M8 3.5v9M6.5 12.5h3" />,
  Button: (
    <>
      <rect x="2" y="4.5" width="12" height="7" rx="2.5" />
      <path d="M5.5 8h5" />
    </>
  ),
  Divider: <path d="M2.5 8h11M5 4h6M5 12h6" />,
  Spacer: (
    <path d="M2.5 4v8M13.5 4v8M5 8h6M6.5 6.5 5 8l1.5 1.5M9.5 6.5 11 8 9.5 9.5" />
  ),
  Layer: <path d="m8 2.5 5.5 3L8 8.5l-5.5-3zM2.5 8.5l5.5 3 5.5-3" />,
  LayerItem: (
    <>
      <path d="M3 3h10v10H3z" opacity=".35" />
      <path d="M8.5 3H13v4.5H8.5z" />
    </>
  ),
  Image: (
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
      <path d="m3 11 3-3 2.5 2.5L10.5 8.5 13 11M10.5 6h0" />
    </>
  ),
  AspectRatio: <path d="M2.5 4h11v8h-11zM5 8V6.5h1.5M11 8v1.5H9.5" />,
  Container: <path d="M5 3v10M11 3v10M2 8h3M11 8h3M7 8h2" />,
  Icon: (
    <path d="m8 2.5 1.6 3.6 3.9.4-2.9 2.6.8 3.9L8 11l-3.4 2 .8-3.9-2.9-2.6 3.9-.4z" />
  ),
  LinkButton: (
    <path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.7.7M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.7-.7" />
  ),
  Checkbox: (
    <>
      <rect x="3" y="3" width="10" height="10" rx="2" />
      <path d="m5.5 8 2 2 3-4" />
    </>
  ),
  Radio: (
    <>
      <circle cx="8" cy="8" r="5" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  Switch: (
    <>
      <rect x="2" y="4.5" width="12" height="7" rx="3.5" />
      <circle cx="10.5" cy="8" r="1.5" />
    </>
  ),
  SegmentedControl: (
    <>
      <rect x="2" y="5" width="12" height="6" rx="1.5" />
      <path d="M8 5v6" />
    </>
  ),
  ValueMenu: (
    <>
      <rect x="2" y="4.5" width="12" height="7" rx="1.5" />
      <path d="m9 7.2 1.3 1.6L11.6 7.2M4.5 8h2.5" />
    </>
  ),
  DatePicker: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5" />
    </>
  ),
  Form: <path d="M3 2.5h10v11H3zM5.5 5.5h5M5.5 8h5M5.5 10.5h3" />,
  FormField: (
    <>
      <path d="M3 4.5h4" />
      <rect x="3" y="7" width="10" height="5" rx="1" />
    </>
  ),
  Dialog: (
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
      <path d="M2.5 6h11M9 10.5h2" />
    </>
  ),
  Drawer: <path d="M2.5 3h11v10h-11zM9.5 3v10" />,
  Tabs: <path d="M2.5 6V3.5h4V6h7v6.5h-11V6M9 6V3.5" />,
  AppShell: <path d="M2.5 3h11v10h-11zM6 3v10M6 6h7.5" />,
  PageToolbar: <path d="M2.5 3h11v10h-11zM2.5 6.5h11M5 4.8h2M10.5 4.8h0" />,
  PageSearch: (
    <>
      <circle cx="7" cy="7" r="3.5" />
      <path d="m9.7 9.7 3.3 3.3" />
    </>
  ),
  ListPage: <path d="M2.5 3h11v10h-11zM5 6h6M5 8h6M5 10h6" />,
  DetailPage: <path d="M2.5 3h11v10h-11zM7 3v10M9 6h2.5M9 8.5h2.5" />,
  SectionGroup: <path d="M3 2.5h10V7H3zM3 9h10v4.5H3z" />,
  SectionColumns: <path d="M2.5 3h4.5v4H2.5zM2.5 9h4.5v4H2.5zM9 3h4.5v10H9z" />,
  SectionColumn: (
    <>
      <path d="M9 3h4.5v10H9z" opacity=".35" />
      <path d="M2.5 3h4.5v4H2.5zM2.5 9h4.5v4H2.5z" />
    </>
  ),
  Avatar: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M4.6 12.2a3.7 3.7 0 0 1 6.8 0M9.8 6.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z" />
    </>
  ),
  Badge: (
    <>
      <rect x="1.5" y="5" width="13" height="6" rx="3" />
      <path d="M4.5 8h0M7 8h4.5" />
    </>
  ),
  Stat: <path d="M2.5 4h5M2.5 7.5h7M2.5 10h7M12.5 12V4M10.5 6l2-2 2 2" />,
  Tree: <path d="M3 3h5M3 3v9.5h4M3 8h4M9.5 8h4M9.5 12.5h4" />,
  Meter: <path d="M2 6.5h12v3H2zM4 8h5M2.5 3.5h4M12 3.5h1.5" />,
  BarList: <path d="M2.5 3.5h11M2.5 8h7M2.5 12.5h4" />,
  FilterBar: <path d="M2 4h12M4.5 8h7M6.5 12h3" />,
  Spinner: <path d="M8 2.5A5.5 5.5 0 1 1 2.5 8" />,
  Pagination: <path d="m4.5 5-3 3 3 3m7-6 3 3-3 3M6.5 8h0M8 8h0M9.5 8h0" />,
  Breadcrumbs: <path d="M1.5 8h3M6 5.5 8.5 8 6 10.5M10.5 8h4" />,
  NumberField: <path d="M2 4.5h12v7H2zM4.5 8h2M9 8h3m-1.5-1.5v3" />,
  FileField: <path d="M2.5 9.5v3h11v-3M8 10V3M5.5 5.5 8 3l2.5 2.5" />,
  EmptyState: (
    <>
      <path d="M2.5 3h11v10h-11z" strokeDasharray="2 1.6" />
      <path d="M5.5 7h5M6.5 9.5h3" />
    </>
  ),
  Alert: (
    <>
      <path d="M2 4h12v8H2z" />
      <path d="M4.5 6.5v1.8M4.5 10h0M7 7h5M7 9.3h3" />
    </>
  ),
  List: <path d="M3 4h0M3 8h0M3 12h0M5.5 4H13M5.5 8H13M5.5 12H13" />,
  ListItem: <path d="M2.5 5h11v6h-11zM5 8h0M7 8h4" />,
  MediaCard: (
    <path d="M3 2.5h10v11H3zM3 8.5h10M5 8.5 7.5 6l2 2 1.2-1.2L13 8.5M5 11h4" />
  ),
  StatGroup: (
    <path d="M2 3.5h5.5V7H2zM8.5 3.5H14V7H8.5zM2 9h5.5v3.5H2zM8.5 9H14v3.5H8.5z" />
  ),
  Disclosure: <path d="M3 3.5 5.5 6 3 8.5M7.5 6H13M7.5 9.5H13M7.5 12.5h4" />,
  Actions: <path d="M2 6h4v4H2zM7.5 6h3v4h-3zM12 8h0M13.5 8h0M15 8h0" />,
  PageHeader: <path d="M2.5 4.5h6M2.5 7h4M10.5 4h3v3h-3zM2.5 11h11" />,
  SettingSection: (
    <path d="M2 4h3.5M2 6.5h2.5M7.5 3H14v10H7.5zM9.5 6h2.5M9.5 9h2.5" />
  ),
  DangerZone: (
    <>
      <path d="M2.5 3h11v10h-11zM2.5 6.5h11" />
      <path d="M8 8.3v1.5M8 11.3h0" />
    </>
  ),
  PageTransition: (
    <>
      <path d="M2.5 3.5h5v9h-5z" opacity=".35" />
      <path d="M13.5 3.5h-3v9h3M6 8h5.5M9.5 6l2 2-2 2" />
    </>
  ),
  SectionHeading: <path d="M3 4.5h7M3 8h10M3 11h10" />,
  Table: <path d="M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.6h11M6.5 6.3V13" />,
  TableRow: <path d="M2.5 5.5h11v5h-11zM6.2 5.5v5M9.8 5.5v5" />,
  TableCell: <path d="M4 5h8v6H4z" />,
  ScrollArea: <path d="M2.5 3h11v10h-11zM11 5.5v3" />,
  SplitLayout: <path d="M2.5 3h11v10h-11zM8 3v10M6.5 7v2M9.5 7v2" />,
  Skeleton: <path d="M3 4.5h10M3 8h10M3 11.5h6" strokeDasharray="1.5 2.2" />,
  Progress: (
    <>
      <rect x="2" y="6" width="12" height="4" rx="2" />
      <path d="M4 8h4" />
    </>
  ),
  fixed: <path d="M3 4v8M13 4v8M3 8h10" />,
  hug: <path d="M2 8h4M10 8h4M4.5 6 6.5 8l-2 2M11.5 6l-2 2 2 2" />,
  fill: <path d="M2.5 8h11M4.5 6l-2 2 2 2M11.5 6l2 2-2 2" />,
  frame: <path d="M5 2.5v11M11 2.5v11M2.5 5h11M2.5 11h11" />,
  split: <path d="M2.5 3.5h11v9h-11zM8 3.5v9" />,
  tabs: <path d="M2.5 6h11v6.5h-11zM2.5 6V3.5H7L8 6" />,
  panelLeft: <path d="M2.5 3.5h11v9h-11zM6 3.5v9M10.5 6.5 9 8l1.5 1.5" />,
  panelRight: <path d="M2.5 3.5h11v9h-11zM10 3.5v9M5.5 6.5 7 8 5.5 9.5" />,
  at: (
    <path d="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM10.5 5.5V9a1.5 1.5 0 0 0 3 0V8a5.5 5.5 0 1 0-2.2 4.4" />
  ),
  pencil: <path d="m3 13 .7-2.9 7-7 2.2 2.2-7 7zM9.3 4.5l2.2 2.2" />,
  trash: (
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v3.5M9 7v3.5" />
  ),
  expand: <path d="M9.5 3H13v3.5M13 3 9 7M6.5 13H3V9.5M3 13l4-4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  chats: <path d="M3 3.5h10v7H7L4.5 13v-2.5H3zM5.5 6h5M5.5 8.2h3" />,
  offline: (
    <path d="M2 6.5a9 9 0 0 1 4-2.2M10 4.3a9 9 0 0 1 4 2.2M4.5 9a5 5 0 0 1 3-1.4M11.5 9 11 8.6M8 12h0M3 3l10 10" />
  ),
  frames: <path d="M2 4h3v8H2zM6.5 4h2.5v8H6.5zM10.5 4H14v8h-3.5z" />,
  chevron: <path d="m6.5 5 3 3-3 3" />,
  lock: (
    <>
      <rect x="4" y="7.5" width="8" height="5.5" rx="1" />
      <path d="M5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2" />
    </>
  ),
  unlock: (
    <>
      <rect x="4" y="7.5" width="8" height="5.5" rx="1" />
      <path d="M5.5 7.5V5a2.5 2.5 0 0 1 4.8-1" />
    </>
  ),
  repeat: (
    <path d="M4 9V6.5h7.5M9.5 4.5l2 2-2 2M12 7v2.5H4.5M6.5 11.5l-2-2 2-2" />
  ),
  undo: <path d="M6 3.5 3 6.5l3 3M3.5 6.5H10a3 3 0 0 1 0 6H7.5" />,
  redo: <path d="m10 3.5 3 3-3 3M12.5 6.5H6a3 3 0 0 0 0 6h2.5" />,
  cursor: <path d="m3.5 3 9 4-4 1.5L7 12.5z" />,
  play: <path d="M5 3.5v9L12.5 8z" />,
  code: <path d="M5.5 4.5 2.5 8l3 3.5M10.5 4.5l3 3.5-3 3.5" />,
  sun: (
    <>
      <circle cx="8" cy="8" r="2.5" />
      <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" />
    </>
  ),
  moon: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5z" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4" />
      <path d="m10 10 3.5 3.5" />
    </>
  ),
  help: (
    <path d="M6 6a2 2 0 1 1 2.7 1.9c-.5.2-.7.6-.7 1.1v.5M8 12h0M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z" />
  ),
  wrap: <path d="M3 4.5h10M3 8h7.5a2 2 0 0 1 0 4H8M9.5 10.5 8 12l1.5 1.5" />,
  gap: <path d="M3 3v10M13 3v10M6.5 8h3" />,
  padding: <path d="M2.5 2.5h11v11h-11zM5.5 5.5h5v5h-5z" />,
  paddingAxes: <path d="M2.5 2.5h11v11h-11zM5 6v4M11 6v4M6.5 5h3M6.5 11h3" />,
  paddingSides: <path d="M5.5 2.5h5M5.5 13.5h5M2.5 5.5v5M13.5 5.5v5" />,
  radius: <path d="M3 13V8a5 5 0 0 1 5-5h5" />,
  eye: (
    <>
      <path d="M1.8 8S4 4 8 4s6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  eyeOff: (
    <path d="M1.8 8S4 4 8 4s6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4zM3 13 13 3" />
  ),
  agent: (
    <path d="M7 3c.6 3 1.7 4.1 4.7 4.7-3 .6-4.1 1.7-4.7 4.7-.6-3-1.7-4.1-4.7-4.7C5.3 7.1 6.4 6 7 3zM12.5 2v3M14 3.5h-3M12.5 11.5v2.5M13.7 12.7h-2.5" />
  ),
  check: <path d="m3.5 8.5 3 3 6-7" />,
  tidy: (
    <path d="M3 13 9.5 6.5M8 5l3 3M11.5 2.5v3M10 4h3M4.5 3.5v2M3.5 4.5h2M12.5 9.5v2M11.5 10.5h2" />
  ),
  Comment: <path d="M3 3.5h10v7H7.5L5 13v-2.5H3zM5.5 6h5M5.5 8h3" />,
  CommentThread: <path d="M2.5 2.5h7v4.5h-7zM4.5 7v4.5H7M7 9.5h6.5V13H7z" />,
  CommentComposer: <path d="M2.5 4h11v8h-11zM4.5 6.5h4M9.5 9.5h2" />,
  ReactionPicker: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6 6.5h0M10 6.5h0M5.7 9.3a2.6 2.6 0 0 0 4.6 0" />
    </>
  ),
  CommentReactions: (
    <>
      <rect x="1.5" y="5" width="6" height="6" rx="3" />
      <rect x="8.5" y="5" width="6" height="6" rx="3" />
    </>
  ),
  Mention: (
    <>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M10.2 5.8v3a1.6 1.6 0 0 0 3.2 0V8A5.4 5.4 0 1 0 11 12.5" />
    </>
  ),
  add: <path d="M8 3.5v9M3.5 8h9" />,
  minus: <path d="M3.5 8h9" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1.5" />,
  send: <path d="M8 13V3M4 7l4-4 4 4" />,
  history: <path d="M3 8a5 5 0 1 0 1.6-3.7M3 3v2.5h2.5M8 5.5V8l2 1.5" />,
  alert: <path d="M8 2.5 14 13H2zM8 6.5V9M8 11h0" />,
} satisfies Record<string, ReactNode>;

const alike: Record<string, GlyphName> = {
  Breadcrumb: "LinkButton",
  TreeItem: "ListItem",
  DateField: "DatePicker",
  DateTimeField: "DatePicker",
  TimeField: "DatePicker",
  "nox.preset.row": "StackRow",
  "nox.preset.column": "Stack",
  "nox.preset.wrap": "wrap",
  "nox.preset.align": "StackRow",
  "nox.preset.padding": "padding",
  "nox.preset.sized-box": "fixed",
  "nox.preset.expanded": "fill",
  "nox.preset.flexible": "hug",
  "nox.preset.center": "LayerItem",
  "nox.preset.split": "Drawer",
  "nox.preset.card": "Section",
  "nox.preset.avatar": "Image",
  "nox.preset.section-columns": "SectionColumns",
  "nox.preset.checkbox-field": "Checkbox",
  "nox.preset.menu-field": "ValueMenu",
  "nox.preset.setting-row": "Switch",
  "nox.preset.discussion": "CommentThread",
  "nox.preset.badge": "Badge",
  "nox.preset.figures": "Stat",
  SwitchField: "Switch",
  CheckboxField: "Checkbox",
  DangerZoneRow: "ListItem",
  CommentActions: "Button",
  CommentDateDivider: "Divider",
  CommentFormatToolbar: "PageToolbar",
  DialogHeader: "SectionHeading",
  DialogTitle: "Text",
  DialogDescription: "Text",
  DialogBody: "Section",
  DialogFooter: "Dialog",
  SectionLayout: "SectionGroup",
  SectionScrollArea: "ScrollArea",
  TableSection: "Table",
  TableScrollArea: "ScrollArea",
  TableCaption: "Text",
  TableHeader: "Section",
  TableBody: "Table",
  TableFooter: "Dialog",
  TableHead: "TableCell",
  ResourceTable: "Table",
  ResourceLink: "LinkButton",
};
const drawing = (name: string) =>
  paths[name as GlyphName] ?? paths[alike[name]] ?? paths.Box;

export type GlyphName = keyof typeof paths;
export function Glyph({
  name,
  size = 16,
}: {
  name: GlyphName | (string & {});
  size?: number;
}) {
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {drawing(name)}
    </svg>
  );
}
