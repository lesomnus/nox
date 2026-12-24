import type { ComponentPropsWithRef } from "react";

export function Divider({
  vertical = false,
  decorative = false,
  style,
  ...props
}: Omit<ComponentPropsWithRef<"div">, "children"> & {
  vertical?: boolean;
  decorative?: boolean;
}) {
  return (
    <div
      role={decorative ? "presentation" : "separator"}
      aria-orientation={
        decorative ? undefined : vertical ? "vertical" : "horizontal"
      }
      {...props}
      style={{
        alignSelf: "stretch",
        flexShrink: 0,
        background: "var(--ui-shade-48)",
        ...(vertical ? { width: 1 } : { height: 1 }),
        ...style,
      }}
    />
  );
}
