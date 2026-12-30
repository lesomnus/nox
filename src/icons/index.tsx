import type { ComponentPropsWithRef } from "react";

export type IconProps = Omit<ComponentPropsWithRef<"svg">, "children"> & {
  /** Width and height in CSS pixels unless overridden individually. */
  size?: number | string;
};

function Icon({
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
    <Icon {...props}>
      <path d="M8 3.5v9m-4.5-4.5h9" />
    </Icon>
  );
}
export function TrashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 4.5h10m-8.5 0 .7 8.1a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.1M6 4.5V3h4v1.5M7 7v4m2-4v4" />
    </Icon>
  );
}
export function PencilIcon(props: IconProps) {
  return (
    <Icon viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="m15 5 4 4M4 20l4.5-1 12-12a2.83 2.83 0 0 0-4-4l-12 12L4 20Z" />
    </Icon>
  );
}
export function XIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m4 4 8 8m0-8-8 8" />
    </Icon>
  );
}
export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3 8 3.5 3.5L13 5" />
    </Icon>
  );
}
export function ArrowLeftIcon(props: IconProps) {
  return (
    <Icon viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <path d="M19 12H5m6-6-6 6 6 6" />
    </Icon>
  );
}
export function HamburgerIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 4h11m-11 4h11m-11 4h11" />
    </Icon>
  );
}
export function EllipsisIcon(props: IconProps) {
  return (
    <Icon viewBox="0 0 18 18" fill="currentColor" stroke="none" {...props}>
      <circle cx="4" cy="9" r="1.5" />
      <circle cx="9" cy="9" r="1.5" />
      <circle cx="14" cy="9" r="1.5" />
    </Icon>
  );
}
export function FunnelIcon(props: IconProps) {
  return (
    <Icon strokeWidth={1.4} {...props}>
      <path d="M2 3h12L9.5 8v4l-3 1V8z" />
    </Icon>
  );
}
export function MagnifyingGlassIcon(props: IconProps) {
  return (
    <Icon viewBox="0 0 24 24" strokeWidth={1.6} {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </Icon>
  );
}
export function BanIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0ZM4.1 4.1l7.8 7.8" />
    </Icon>
  );
}
export function PauseIcon(props: IconProps) {
  return (
    <Icon fill="currentColor" stroke="none" {...props}>
      <rect x="4" y="3" width="3" height="10" rx=".75" />
      <rect x="9" y="3" width="3" height="10" rx=".75" />
    </Icon>
  );
}
export function PlayIcon(props: IconProps) {
  return (
    <Icon fill="currentColor" stroke="none" {...props}>
      <path d="M5 3v10l8-5z" />
    </Icon>
  );
}
