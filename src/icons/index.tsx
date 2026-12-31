import type { ComponentPropsWithRef } from "react";

export type IconProps = Omit<ComponentPropsWithRef<"svg">, "children"> & {
  /** Width and height in CSS pixels unless overridden individually. */
  size?: number | string;
};

/** The frame of every icon. An app draws its own shapes in it, on a square of 24 units. */
export function IconFrame({
  size = 16,
  children,
  ...props
}: IconProps & Pick<ComponentPropsWithRef<"svg">, "children">) {
  const labelled = props["aria-label"] || props["aria-labelledby"];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? "img" : undefined}
      {...props}
    >
      {children}
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M8 3.5v9m-4.5-4.5h9" />
    </IconFrame>
  );
}
export function TrashIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M3 4.5h10m-8.5 0 .7 8.1a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.1M6 4.5V3h4v1.5M7 7v4m2-4v4" />
    </IconFrame>
  );
}
export function PencilIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="m15 5 4 4M4 20l4.5-1 12-12a2.83 2.83 0 0 0-4-4l-12 12L4 20Z" />
    </IconFrame>
  );
}
export function XIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="m4 4 8 8m0-8-8 8" />
    </IconFrame>
  );
}
export function CheckIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="m3 8 3.5 3.5L13 5" />
    </IconFrame>
  );
}
export function ArrowLeftIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M19 12H5m6-6-6 6 6 6" />
    </IconFrame>
  );
}
export function HamburgerIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M2.5 4h11m-11 4h11m-11 4h11" />
    </IconFrame>
  );
}
export function EllipsisIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 18 18" fill="currentColor" stroke="none" {...props}>
      <circle cx="4" cy="9" r="1.5" />
      <circle cx="9" cy="9" r="1.5" />
      <circle cx="14" cy="9" r="1.5" />
    </IconFrame>
  );
}
export function FunnelIcon(props: IconProps) {
  return (
    <IconFrame strokeWidth={1.4} {...props}>
      <path d="M2 3h12L9.5 8v4l-3 1V8z" />
    </IconFrame>
  );
}
export function MagnifyingGlassIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </IconFrame>
  );
}
export function BanIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0ZM4.1 4.1l7.8 7.8" />
    </IconFrame>
  );
}
export function PauseIcon(props: IconProps) {
  return (
    <IconFrame fill="currentColor" stroke="none" {...props}>
      <rect x="4" y="3" width="3" height="10" rx=".75" />
      <rect x="9" y="3" width="3" height="10" rx=".75" />
    </IconFrame>
  );
}
export function PlayIcon(props: IconProps) {
  return (
    <IconFrame fill="currentColor" stroke="none" {...props}>
      <path d="M5 3v10l8-5z" />
    </IconFrame>
  );
}
export function ChevronLeftIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="m15 5-7 7 7 7" />
    </IconFrame>
  );
}
export function ChevronRightIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="m9 5 7 7-7 7" />
    </IconFrame>
  );
}
export function ArrowUpRightIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M7 17 17 7m-8 0h8v8" />
    </IconFrame>
  );
}
export function ArrowsLeftRightIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" />
    </IconFrame>
  );
}
export function TilesIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 4h7v9H4zm9 0h7v5h-7zm0 7h7v9h-7zm-9 4h7v5H4z" />
    </IconFrame>
  );
}
export function BoxIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zm-8 4.5 8 4.5 8-4.5M12 12v9" />
    </IconFrame>
  );
}
export function BuildingIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M3 21h18M5 21V5l9-2v18m0-12 5 2v10M9 8.5h1m-1 4h1m-1 4h1" />
    </IconFrame>
  );
}
export function CalendarIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 6h16v14H4zm0 4.5h16M8 3.5V8m8-4.5V8" />
    </IconFrame>
  );
}
export function ArchiveIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 4h16v5H4zm1.5 5v11h13V9M10 13h4" />
    </IconFrame>
  );
}
export function ClipboardCheckIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M9 5H5v16h14V5h-4M9 3h6v4H9zm-.5 11 2.5 2.5 4.5-5" />
    </IconFrame>
  );
}
export function WrenchIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M20.5 7.5 17 11l-4-4 3.5-3.5a5 5 0 0 0-6.3 6.3L3.7 16.3a2.8 2.8 0 0 0 4 4l6.5-6.5a5 5 0 0 0 6.3-6.3Z" />
    </IconFrame>
  );
}
export function ReceiptIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zm3 5h6m-6 4h6" />
    </IconFrame>
  );
}
export function ChartIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 20h16M7 16.5v-5m5 5V5m5 11.5V9" />
    </IconFrame>
  );
}
export function UserIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </IconFrame>
  );
}
export function UsersIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.9a3.5 3.5 0 0 1 0 6.2m2 3.4a6.5 6.5 0 0 1 3.5 5.5" />
    </IconFrame>
  );
}
export function SlidersIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="15" cy="7" r="2.5" />
      <circle cx="9" cy="17" r="2.5" />
      <path d="M4 7h8.5m5 0H20M4 17h2.5m5 0H20" />
    </IconFrame>
  );
}
export function ScanIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4m0-4h16" />
    </IconFrame>
  );
}
export function BellIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 1.5h-15zM10 20.5h4" />
    </IconFrame>
  );
}
export function LinkIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M10 14a4 4 0 0 0 6 .5l3-3A4 4 0 0 0 13.3 5.8L12 7.1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" />
    </IconFrame>
  );
}
export function FileIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M6 3h8l4 4v14H6zm8 0v4h4" />
    </IconFrame>
  );
}
export function TagIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M4 4h8l8 8-8 8-8-8zm4 4v0" />
    </IconFrame>
  );
}
export function ContrastIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </IconFrame>
  );
}
export function DotIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
    </IconFrame>
  );
}
