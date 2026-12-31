import { useEffect, useRef, useState, type ReactNode } from "react";
import { Popover, type PopoverPosition } from "../popover/popover";
import styles from "./tooltip.module.css";

export type TooltipProps = {
  /** A few words. Nobody can press what is in it, and a touch does not show it. */
  content: ReactNode;
  /** One control, such as a Button or a link. */
  children: ReactNode;
  placement?: PopoverPosition;
  /** Milliseconds that a pointer has to rest on the control. The keyboard shows it at once. */
  delay?: number;
};

/** What a control means, shown for a pointer that rests on it and for the keyboard. */
export function Tooltip({
  content,
  children,
  placement = "top",
  delay = 400,
}: TooltipProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const wrapper = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = () =>
    setAnchor(wrapper.current?.firstElementChild as HTMLElement | null);
  const hide = () => {
    clearTimeout(timer.current);
    setAnchor(null);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span
      ref={wrapper}
      className={styles.tooltip}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        clearTimeout(timer.current);
        timer.current = setTimeout(show, delay);
      }}
      onPointerLeave={hide}
      // A press has said what it does, and may open something in this place.
      onPointerDown={hide}
      onFocus={(event) => {
        if (event.target.matches(":focus-visible")) show();
      }}
      onBlur={hide}
    >
      {children}
      {content !== "" && content != null && (
        <Popover
          content={content}
          anchor={anchor}
          open={!!anchor}
          onOpenChange={(open) => !open && hide()}
          placement={placement}
        />
      )}
    </span>
  );
}
