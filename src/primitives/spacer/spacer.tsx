import type { ComponentPropsWithRef } from "react";

export function Spacer({
  style,
  ...props
}: Omit<ComponentPropsWithRef<"div">, "children">) {
  return (
    <div aria-hidden="true" {...props} style={{ flex: "1 1 0", ...style }} />
  );
}
