import type { ComponentPropsWithRef, ReactNode } from "react";
import type { ButtonAnchorProps } from "../button/button";
import { LinkButtonBase } from "./link-button-base";

type LinkProps = ComponentPropsWithRef<"a"> & {
  /** Trailing decoration; pass null to hide the default arrow. */
  trailing?: ReactNode;
};

export type TableLinkButtonProps = LinkProps &
  Pick<
    ButtonAnchorProps,
    "rowAware" | "effect" | "effectOptions" | "pressTarget"
  > & {
    variant: "table";
    /** A leading icon with a fixed size and inset. */
    icon?: ReactNode;
    leading?: ReactNode;
    detail?: ReactNode;
    /** Mute the surface without disabling navigation. */
    inactive?: boolean;
    /** No surface until the pointer is on the link, for a table with one in every row. */
    plain?: boolean;
  };

export type LinkButtonProps =
  | (LinkProps & {
      /** inline has an outline as high as a button. text is part of the text around it. */
      variant?: "inline" | "text";
    })
  | TableLinkButtonProps;

export function LinkButton(props: LinkButtonProps) {
  return <LinkButtonBase {...props} />;
}
