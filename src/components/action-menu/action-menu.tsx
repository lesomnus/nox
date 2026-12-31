import { MoreIcon } from "../../icons/semantic";
import styles from "./action-menu.module.css";
import dialogStyles from "../dialog-surface/dialog-surface.module.css";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { Button, type ButtonProps } from "../button/button";
import {
  MenuSurface,
  menuPixelSize,
  snapMenuPosition,
} from "../menu-surface/menu-surface";
import {
  MenuFrame,
  menuFixedHeight,
  menuColumnMultiple,
  hasMenuRegion,
} from "../menu-surface/menu-frame";
import { MenuScrollArea } from "../menu-surface/menu-scroll-area";
import { useMenuAction } from "../menu-surface/use-menu-action";
import { useUI } from "../../providers/ui-provider";
import {
  MenuDivider,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
} from "../menu-surface/menu-item";

export type MenuMotionDirection =
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";
export type ActionMenuMotion =
  | boolean
  | `from-${MenuMotionDirection}`
  | {
      from: MenuMotionDirection;
      effect: "slide" | "reveal";
    };

export type ActionMenuItem = {
  label: string;
  className?: string;
  icon?: ReactNode;
  shortcut?: string | readonly string[];
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  run: (trigger: HTMLButtonElement) => unknown;
};

export type ActionMenuGroup = {
  label: string;
  items: ActionMenuItem[];
  /** Row groups keep equal-width icon/label actions inside the scrolling body. */
  layout?: "column" | "row";
};

/**
 * The row of controls that the trigger is in. A menu below a lower trigger would cover
 * the end of a higher button beside it, above all where the menu is as wide as a phone.
 */
function rowOf(trigger: HTMLElement, own: DOMRect) {
  let { top, bottom } = own;
  for (const node of trigger.parentElement?.children ?? []) {
    if (node === trigger || !node.matches("button, a, .action-menu")) continue;
    const box = node.getBoundingClientRect();
    // Not one in another line, nor something much larger than a button.
    if (box.top >= own.bottom || box.bottom <= own.top || box.height > 64)
      continue;
    top = Math.min(top, box.top);
    bottom = Math.max(bottom, box.bottom);
  }
  return { top, bottom };
}

export function ActionMenu({
  label,
  items = [],
  groups,
  header,
  footer,
  disabled = false,
  placement = "below",
  gap: requestedGap = 4,
  motion = true,
  position: customPosition,
  status,
  triggerContent,
  disabledReason,
  triggerClassName = "",
  variant = "default",
  size,
  scrollbarOffset,
  awaitAction = false,
  open: controlledOpen,
  onOpenChange,
}: {
  label: string;
  /** Always visible above/below the scrolling action list. */
  header?: ReactNode;
  footer?: ReactNode;
  items?: ActionMenuItem[];
  groups?: ActionMenuGroup[];
  disabled?: boolean;
  placement?: "above" | "below" | "right";
  /** Space in pixels between the trigger and automatically positioned popup. */
  gap?: number | ((trigger: HTMLButtonElement) => number);
  /** Override popup origin; viewport bounds are still enforced. */
  position?: (trigger: DOMRect) => { left: number; top: number };
  /** Animated by default; true reveals from the trigger-facing edge. False disables motion. Explicit directions remain independent of placement. */
  motion?: ActionMenuMotion;
  status?: string;
  /** Custom trigger content; defaults to the More (ellipsis) icon. */
  triggerContent?: ReactNode;
  disabledReason?: string;
  triggerClassName?: string;
  /** The look of the trigger. `"toolbar"` is the low one of a bar with icons. */
  variant?: ButtonProps["variant"];
  /** The height of the trigger, that of the buttons beside it. */
  size?: ButtonProps["size"];
  /** Handle-center offset in pixels: positive inside, negative outside. */
  scrollbarOffset?: number;
  /** Keep the menu open while run settles; rejection stays beside the clicked item. */
  awaitAction?: boolean;
  /** Controlled visibility; omit to let the trigger and dismissal manage it. */
  open?: boolean;
  /** Reports trigger, selection and dismissal requests, including in controlled mode. */
  onOpenChange?: (open: boolean) => void;
}) {
  const offset = Number.isFinite(scrollbarOffset) ? scrollbarOffset : undefined;
  const actionGroups: ActionMenuGroup[] = groups ?? [{ label: "", items }];
  const { t } = useUI();
  const hasHeader = hasMenuRegion(header);
  const hasFooter = hasMenuRegion(footer);
  const hasRegions = hasHeader || hasFooter;
  const automaticMotion = motion === true;
  const reveal =
    automaticMotion ||
    (typeof motion === "object" && motion.effect === "reveal");
  const direction =
    typeof motion === "object"
      ? `from-${motion.from}`
      : typeof motion === "string"
        ? motion
        : automaticMotion
          ? placement === "right"
            ? "from-left"
            : placement === "above"
              ? "from-bottom-right"
              : "from-top-right"
          : undefined;
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = useCallback(
    (value: boolean) => {
      if (controlledOpen === undefined) setLocalOpen(value);
      onOpenChange?.(value);
    },
    [controlledOpen, onOpenChange],
  );
  const trigger = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const id = useId();
  const action = useMenuAction(awaitAction, close);
  useEffect(() => {
    if (disabled) close();
  }, [disabled]);
  function close(restore = false) {
    action.clear();
    setOpen(false);
    if (restore)
      trigger.current?.querySelector("button")?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open || !menu.current) return;
    const popup = menu.current;
    const entranceFrom = (from: MenuMotionDirection) => {
      if (!automaticMotion) return;
      popup.dataset.enterFrom = `from-${from}`;
      const frame = popup.querySelector<HTMLElement>("[data-menu-frame]");
      if (frame) frame.dataset.enterFrom = `from-${from}`;
    };
    const place = () => {
      const button = trigger.current!.querySelector("button")!;
      const bounds = button.getBoundingClientRect();
      const gap =
        typeof requestedGap === "function"
          ? requestedGap(button)
          : requestedGap;
      const { top: rowTop, bottom: rowBottom } = rowOf(
        trigger.current!,
        bounds,
      );
      const inset = 8;
      const outside = Math.max(0, -(offset ?? 0));
      const rightInset = inset + outside;
      const style = getComputedStyle(popup);
      const horizontalChrome =
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight) +
        parseFloat(style.borderLeftWidth) +
        parseFloat(style.borderRightWidth);
      // Resolve the CSS width afresh so a constrained menu grows back on resize.
      popup.style.width = "";
      const columns = menuColumnMultiple(popup);
      const pixel = menuPixelSize(popup);
      const preferredWidth =
        Math.ceil(
          (popup.getBoundingClientRect().width - horizontalChrome) /
            columns /
            pixel,
        ) *
        columns *
        pixel;
      const availableWidth =
        Math.floor(
          (window.innerWidth - inset - rightInset - horizontalChrome) /
            columns /
            pixel,
        ) *
        columns *
        pixel;
      popup.style.width = `${Math.max(0, Math.min(preferredWidth, availableWidth)) + horizontalChrome}px`;
      const chrome =
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      const fixed = menuFixedHeight(popup);
      const maxViewport =
        parseFloat(style.getPropertyValue("--ui-menu-scroll-max-height")) ||
        window.innerHeight;
      const preferredHeight =
        Math.min(viewport.current?.scrollHeight ?? 0, maxViewport) +
        chrome +
        fixed;
      const constrainHeight = (available: number) => {
        popup.style.maxHeight = `${Math.floor(Math.max(0, available))}px`;
        popup.style.setProperty(
          "--menu-scroll-max-height",
          `${Math.floor(Math.max(0, available - chrome - fixed))}px`,
        );
      };
      popup.style.bottom = "auto";
      if (customPosition) {
        const origin = customPosition(bounds);
        constrainHeight(window.innerHeight - 8);
        popup.style.left = `${Math.max(4, Math.min(origin.left, window.innerWidth - popup.offsetWidth - 4 - outside))}px`;
        popup.style.top = `${Math.max(4, Math.min(origin.top, window.innerHeight - popup.offsetHeight - 4))}px`;
        return;
      }
      if (placement === "right") {
        entranceFrom("left");
        constrainHeight(window.innerHeight - 2 * inset);
        popup.style.left = `${Math.max(inset, Math.min(bounds.right + gap, window.innerWidth - popup.offsetWidth - rightInset))}px`;
        const height = popup.getBoundingClientRect().height;
        popup.style.top = `${Math.max(inset, Math.min(bounds.bottom - height, window.innerHeight - height))}px`;
        return;
      }
      const above = Math.max(0, rowTop - gap - inset);
      const below = Math.max(0, window.innerHeight - rowBottom - gap - inset);
      const upward =
        placement === "above"
          ? above >= preferredHeight || above > below
          : below < preferredHeight && above > below;
      constrainHeight(Math.min(window.innerHeight / 2, upward ? above : below));
      entranceFrom(upward ? "bottom-right" : "top-right");
      // Anchor the near edge directly: content/font changes must not alter the gap.
      popup.style.top = upward ? "auto" : `${rowBottom + gap}px`;
      popup.style.bottom = upward
        ? `${window.innerHeight - rowTop + gap}px`
        : "auto";
      // A trigger near the left edge cannot keep a wide menu right-aligned.
      // Bound both edges after measuring the popup's actual width.
      const right = Math.max(rightInset, window.innerWidth - bounds.right);
      popup.style.right = `${Math.min(right, Math.max(rightInset, window.innerWidth - popup.offsetWidth - inset))}px`;
    };
    const position = () => {
      place();
      snapMenuPosition(popup);
    };
    position();
    if (offset !== undefined) {
      const frame = popup.querySelector<HTMLElement>("[data-menu-frame]");
      if (
        frame &&
        frame
          .getAnimations()
          .every((animation) => animation.playState === "finished")
      ) {
        frame.style.maskImage = "none";
        frame.style.animation = "none";
      }
    }
    popup
      .querySelector<HTMLElement>(
        'input:not(:disabled), button:not(:disabled), [tabindex="0"]',
      )
      ?.focus({ preventScroll: true });
    const resize = new ResizeObserver(position);
    resize.observe(popup);
    // Fixed-region controls can resize the editor surrounding the trigger.
    for (
      let node: HTMLElement | null = trigger.current;
      node;
      node = node.parentElement
    )
      resize.observe(node);
    popup
      .querySelectorAll<HTMLElement>("[data-menu-fixed]")
      .forEach((region) => resize.observe(region));
    const scrolled = (event: Event) => {
      if (!popup.contains(event.target as Node)) position();
    };
    window.addEventListener("scroll", scrolled, true);
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", scrolled, true);
    };
  }, [
    open,
    placement,
    requestedGap,
    customPosition,
    hasHeader,
    hasFooter,
    offset,
    automaticMotion,
    direction,
  ]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !trigger.current?.contains(target) &&
        !menu.current?.contains(target) &&
        !action.containsFeedback(target)
      )
        close();
    };
    const resize = () => close();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", resize);
    };
  }, [open, setOpen]);
  return (
    <div className={`${styles.action_menu} action-menu`} ref={trigger}>
      <Button
        variant={variant}
        size={size}
        iconOnly={triggerContent === undefined && variant !== "toolbar"}
        data-action-trigger=""
        className={`toolbar-button ${triggerClassName}`}
        type="button"
        disabled={disabled}
        title={disabled ? disabledReason : undefined}
        aria-label={label}
        aria-description={status}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? (hasRegions ? `${id}-items` : id) : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {triggerContent ?? <MoreIcon size={18} />}
      </Button>
      {open && (
        <MenuSurface
          anchor={trigger.current?.querySelector("button")}
          fillOnNarrow={
            placement !== "right" && !customPosition && (offset ?? 0) >= 0
          }
          className={`${styles.action_menu_popup} ${motion && offset === undefined ? dialogStyles.entrance : ""} action-menu-popup`}
          data-placement={placement}
          data-enter-from={direction}
          data-enter-effect={reveal ? "reveal-frame" : undefined}
          data-scrollbar-offset={offset}
          data-menu-entrance={(motion && offset !== undefined) || undefined}
          style={
            {
              "--action-menu-scrollbar-outset": `${Math.max(0, -(offset ?? 0))}px`,
            } as CSSProperties
          }
          ref={menu}
          id={id}
          role={hasRegions ? "group" : "menu"}
          aria-label={label}
          onBlur={(event) => {
            if (action.isRunning()) return;
            const target = event.relatedTarget as Node | null;
            if (
              !event.currentTarget.contains(target) &&
              !trigger.current?.contains(target) &&
              !action.containsFeedback(target)
            )
              close();
          }}
          onKeyDown={(event) => {
            if (event.defaultPrevented) return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            }
            if (
              event.target instanceof Element &&
              event.target.closest("[data-menu-fixed]")
            )
              return;
            if (
              ["ArrowLeft", "ArrowRight"].includes(event.key) &&
              event.target instanceof Element
            ) {
              const row = event.target.closest(
                '[data-action-menu-layout="row"]',
              );
              if (row) {
                const buttons = [
                  ...row.querySelectorAll<HTMLButtonElement>(
                    '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
                  ),
                ];
                const current = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                if (buttons.length && current >= 0) {
                  event.preventDefault();
                  const next =
                    (current +
                      (event.key === "ArrowLeft" ? -1 : 1) +
                      buttons.length) %
                    buttons.length;
                  buttons[next]?.focus({ preventScroll: true });
                  buttons[next]?.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  });
                }
                return;
              }
            }
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
              event.preventDefault();
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
                ),
              ];
              const current = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? buttons.length - 1
                    : (current +
                        (event.key === "ArrowUp" ? -1 : 1) +
                        buttons.length) %
                      buttons.length;
              buttons[next]?.focus({ preventScroll: true });
              buttons[next]?.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          <MenuFrame
            header={header}
            footer={footer}
            className={
              reveal || (motion && offset !== undefined)
                ? dialogStyles.entrance
                : undefined
            }
            data-enter-from={direction}
            data-enter-effect={reveal ? "reveal" : undefined}
            onAnimationEnd={(event) => {
              if (
                offset !== undefined &&
                event.target === event.currentTarget
              ) {
                event.currentTarget.style.maskImage = "none";
                event.currentTarget.style.animation = "none";
              }
            }}
          >
            <MenuScrollArea
              scrollbarOffset={offset}
              viewportRef={viewport}
              id={hasRegions ? `${id}-items` : undefined}
              role={hasRegions ? "menu" : undefined}
              aria-label={hasRegions ? label : undefined}
              scrollbarLabel={t("Scroll {label}", { label })}
            >
              {actionGroups.map((group, index) => (
                // Groups without a label are told apart by their place.
                <Fragment key={group.label || index}>
                  {index > 0 && <MenuDivider />}
                  <div
                    className="action-menu-group"
                    role="group"
                    aria-label={group.label || undefined}
                    data-action-menu-layout={group.layout}
                    style={
                      {
                        "--action-menu-columns": group.items.length,
                      } as CSSProperties
                    }
                  >
                    {group.label && (
                      <MenuGroupLabel
                        className="action-menu-group-title"
                        aria-hidden="true"
                      >
                        {group.label}
                      </MenuGroupLabel>
                    )}
                    {group.items.map((item, itemIndex) => (
                      <MenuItem
                        key={item.label}
                        className={item.className}
                        type="button"
                        role={
                          item.checked === undefined
                            ? "menuitem"
                            : "menuitemcheckbox"
                        }
                        aria-checked={item.checked}
                        aria-label={item.label}
                        disabled={
                          item.disabled ||
                          (action.pending &&
                            action.activeKey !== `${index}:${itemIndex}`)
                        }
                        loading={
                          action.pending &&
                          action.activeKey === `${index}:${itemIndex}`
                        }
                        danger={item.danger}
                        data-danger={item.danger || undefined}
                        icon={item.icon}
                        trailing={
                          item.shortcut && (
                            <span className={styles.shortcut}>
                              {(typeof item.shortcut === "string"
                                ? [item.shortcut]
                                : item.shortcut
                              ).map((key, index) => (
                                <kbd
                                  key={index}
                                  style={
                                    {
                                      "--shortcut-characters": Math.max(
                                        1,
                                        key.length,
                                      ),
                                    } as CSSProperties
                                  }
                                >
                                  {key}
                                </kbd>
                              ))}
                            </span>
                          )
                        }
                        onClick={(event) => {
                          const button = event.currentTarget;
                          action.invoke(
                            () => item.run(button),
                            button,
                            `${index}:${itemIndex}`,
                          );
                        }}
                      >
                        <MenuItemLabel>{item.label}</MenuItemLabel>
                      </MenuItem>
                    ))}
                  </div>
                </Fragment>
              ))}
              {status && <small role="status">{status}</small>}
            </MenuScrollArea>
          </MenuFrame>
          {action.feedback}
        </MenuSurface>
      )}
    </div>
  );
}
