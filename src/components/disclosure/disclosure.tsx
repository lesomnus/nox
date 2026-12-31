import {
  useId,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { ChevronRightIcon } from "../../icons";
import { useUI } from "../../providers/ui-provider";
import { Button } from "../button/button";
import { filled } from "../tone/tone";
import styles from "./disclosure.module.css";

export type DisclosureProps = Omit<ComponentPropsWithRef<"div">, "onToggle"> & {
  /** What is always there, before the button. It describes the button for a screen reader. */
  summary?: ReactNode;
  /** The text of the button while the rest is hidden, "Show details" by default. */
  label?: ReactNode;
  /** The text while it is shown, "Hide details" by default, or `label` if there is one. */
  openLabel?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** A button that shows more in place. What it shows stays in the document. */
export function Disclosure({
  summary,
  label,
  openLabel,
  open: controlled,
  defaultOpen = false,
  onOpenChange,
  className = "",
  children,
  ...props
}: DisclosureProps) {
  const { t } = useUI();
  const id = useId();
  const [local, setLocal] = useState(defaultOpen);
  const open = controlled ?? local;
  const summed = filled(summary);
  return (
    <div {...props} className={`${styles.disclosure} ${className}`}>
      <div className={styles.head}>
        {summed && (
          <div id={`${id}-summary`} className={styles.summary}>
            {summary}
          </div>
        )}
        <div className={styles.toggle}>
          <Button
            size="compact"
            aria-expanded={open}
            aria-controls={`${id}-panel`}
            aria-describedby={summed ? `${id}-summary` : undefined}
            onClick={() => {
              if (controlled === undefined) setLocal(!open);
              onOpenChange?.(!open);
            }}
          >
            <ChevronRightIcon className={styles.icon} aria-hidden="true" />
            {open
              ? (openLabel ?? label ?? t("Hide details"))
              : (label ?? t("Show details"))}
          </Button>
        </div>
      </div>
      <div id={`${id}-panel`} className={styles.panel} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
