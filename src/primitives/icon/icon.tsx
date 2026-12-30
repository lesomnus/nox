import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ArrowUpRightIcon,
  ArrowsLeftRightIcon,
  TilesIcon,
  BoxIcon,
  BuildingIcon,
  CalendarIcon,
  ArchiveIcon,
  ClipboardCheckIcon,
  WrenchIcon,
  ReceiptIcon,
  ChartIcon,
  UserIcon,
  UsersIcon,
  SlidersIcon,
  ScanIcon,
  BellIcon,
  LinkIcon,
  FileIcon,
  TagIcon,
  ContrastIcon,
  DotIcon,
  ArrowLeftIcon,
  BanIcon,
  CheckIcon,
  EllipsisIcon,
  FunnelIcon,
  HamburgerIcon,
  MagnifyingGlassIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
  type IconProps as SvgIconProps,
} from "../../icons/index";
import { LayoutStyle } from "../layout-props";
import styles from "../layout.module.css";
import { tokenValue, type ColorValue, type ThemeToken } from "../tokens";

// Shape names and the meanings from @lesomnus/nox/icons/semantic.
const icons = {
  plus: PlusIcon,
  trash: TrashIcon,
  pencil: PencilIcon,
  x: XIcon,
  check: CheckIcon,
  "arrow-left": ArrowLeftIcon,
  ellipsis: EllipsisIcon,
  hamburger: HamburgerIcon,
  funnel: FunnelIcon,
  "magnifying-glass": MagnifyingGlassIcon,
  ban: BanIcon,
  pause: PauseIcon,
  play: PlayIcon,
  "chevron-left": ChevronLeftIcon,
  "chevron-right": ChevronRightIcon,
  "arrow-up-right": ArrowUpRightIcon,
  "arrows-left-right": ArrowsLeftRightIcon,
  tiles: TilesIcon,
  box: BoxIcon,
  building: BuildingIcon,
  calendar: CalendarIcon,
  archive: ArchiveIcon,
  "clipboard-check": ClipboardCheckIcon,
  wrench: WrenchIcon,
  receipt: ReceiptIcon,
  chart: ChartIcon,
  user: UserIcon,
  users: UsersIcon,
  sliders: SlidersIcon,
  scan: ScanIcon,
  bell: BellIcon,
  link: LinkIcon,
  file: FileIcon,
  tag: TagIcon,
  contrast: ContrastIcon,
  dot: DotIcon,
  add: PlusIcon,
  erase: TrashIcon,
  edit: PencilIcon,
  close: XIcon,
  cancel: XIcon,
  confirm: CheckIcon,
  back: ArrowLeftIcon,
  more: EllipsisIcon,
  menu: HamburgerIcon,
  filter: FunnelIcon,
  search: MagnifyingGlassIcon,
  revoke: BanIcon,
  suspend: PauseIcon,
  enable: PlayIcon,
  external: ArrowUpRightIcon,
  transfer: ArrowsLeftRightIcon,
  dashboard: TilesIcon,
  asset: BoxIcon,
  place: BuildingIcon,
  stock: ArchiveIcon,
  count: ClipboardCheckIcon,
  work: WrenchIcon,
  purchase: ReceiptIcon,
  report: ChartIcon,
  person: UserIcon,
  people: UsersIcon,
  settings: SlidersIcon,
  notification: BellIcon,
  label: TagIcon,
  theme: ContrastIcon,
};

export type IconName = keyof typeof icons;
export type IconProps = Omit<SvgIconProps, "size" | "color" | "name"> & {
  name: IconName;
  size?: ThemeToken<"iconSize"> | number | (string & {});
  color?: ColorValue;
  /**
   * Names an icon that carries meaning on its own. Without it the icon is
   * decorative, and a button that shows only an icon needs its own aria-label.
   */
  label?: string;
};

/** A Nox icon by name. Import from @lesomnus/nox/icons to bundle only one. */
export function Icon({
  name,
  size = "md",
  color,
  label,
  className,
  style,
  ...props
}: IconProps) {
  const Shape = icons[name];
  const layout = new LayoutStyle()
    .set(styles.icon, "icon-size", tokenValue("iconSize", size))
    .set(styles.color, "color", tokenValue("color", color));
  return (
    <Shape
      aria-label={label || undefined}
      {...props}
      data-icon={name}
      className={layout.className(className)}
      style={layout.style(style)}
    />
  );
}
