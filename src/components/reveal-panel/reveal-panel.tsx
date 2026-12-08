import {
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { dialogEntranceClassName } from "../dialog-surface/dialog-surface";
import styles from "./reveal-panel.module.css";

export type RevealPanelProps = Omit<ComponentPropsWithRef<"div">, "content"> & {
  open: boolean;
  content?: ReactNode;
};

/** Surrounds an existing surface and reveals optional content below it. */
export function RevealPanel({
  open,
  content,
  children,
  className = "",
  ...props
}: RevealPanelProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const source = anchor.current;
    const panel = frame.current;
    if (!open || !source || !panel) return;

    const align = () => {
      panel.style.setProperty(
        "--reveal-panel-anchor-size",
        getComputedStyle(source).blockSize,
      );
    };

    align();
    const observer = new ResizeObserver(align);
    observer.observe(source, { box: "border-box" });
    return () => observer.disconnect();
  }, [open]);

  return (
    <div
      {...props}
      className={`${styles.root} ${className}`}
      data-reveal-panel="root"
      data-open={open || undefined}
    >
      <div ref={anchor} className={styles.anchor} data-reveal-panel="anchor">
        {children}
      </div>
      {open && (
        <div ref={frame} className={styles.frame} data-reveal-panel="frame">
          <div
            className={`${styles.glass} ${dialogEntranceClassName}`}
            data-reveal-panel="glass"
            data-enter-effect="reveal-frame"
            aria-hidden="true"
          />
          {content != null && (
            <div
              className={`${styles.content} ${dialogEntranceClassName}`}
              data-reveal-panel="content"
              data-enter-from="from-top"
              data-enter-effect="reveal"
            >
              {content}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
