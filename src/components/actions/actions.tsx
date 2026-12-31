import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { useUI } from "../../providers/ui-provider";
import { ActionMenu } from "../action-menu/action-menu";
import { Button, ButtonAnchor, type ButtonProps } from "../button/button";
import { fittingActions } from "./fitting-actions";
import styles from "./actions.module.css";

export type ActionItem = {
  /** Tells it apart from the others, if two have the same label. */
  id?: string;
  /** A text, because the menu needs one. */
  label: string;
  /** Called with the button that was pressed, or with the one that opened the menu. */
  onClick?: (trigger: HTMLElement) => unknown;
  /** Makes it a link. */
  href?: string;
  icon?: ReactNode;
  /** A solid one is the main action and never goes into the menu. */
  variant?: "default" | "solid" | "outline";
  danger?: boolean;
  disabled?: boolean;
  /** Always in the menu, such as one that hardly anybody needs. */
  menu?: boolean;
};
export type ActionsProps = Omit<ComponentPropsWithRef<"div">, "children"> & {
  /** In the order of their importance. The last ones go into the menu first. */
  items: readonly ActionItem[];
  /** The height of all of them. */
  size?: ButtonProps["size"];
  /** The name of the menu. Name what it is about if there are several on a page. */
  menuLabel?: string;
};

const keyOf = (item: ActionItem) => item.id ?? item.label;
const gone = new Set<string>();

/** The width in the layout. A dialog that opens or a button that is pressed is scaled. */
function widthOf(node: Element) {
  const css = getComputedStyle(node);
  const width = parseFloat(css.width) || 0;
  if (css.boxSizing === "border-box") return width;
  return (
    width +
    [
      css.paddingLeft,
      css.paddingRight,
      css.borderLeftWidth,
      css.borderRightWidth,
    ].reduce((sum, value) => sum + (parseFloat(value) || 0), 0)
  );
}

/** Goes where the link would go, with a press that the router of the app can take. */
function follow(href: string, from: HTMLElement) {
  const link = document.createElement("a");
  link.href = href;
  link.hidden = true;
  from.after(link);
  link.click();
  link.remove();
}

/** Buttons in one line. What has no room goes into a menu behind "…" at the end. */
export function Actions({
  items,
  size = "default",
  menuLabel,
  className = "",
  ...props
}: ActionsProps) {
  const { t } = useUI();
  const line = useRef<HTMLDivElement>(null);
  // What each button needs, from when it was last shown.
  const widths = useRef(new Map<string, number>());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(gone);
  const [total, setTotal] = useState<number>();
  const now = useRef({ items, hidden });
  now.current = { items, hidden };
  const signature = JSON.stringify([
    size,
    items.map((item) => [
      keyOf(item),
      item.label,
      item.variant,
      !!item.icon,
      !!item.menu,
    ]),
  ]);
  const measured = useRef("");
  useLayoutEffect(() => {
    const node = line.current;
    if (!node) return;
    if (measured.current !== signature) {
      measured.current = signature;
      widths.current.clear();
      // All have to be there once to be measured.
      if (now.current.hidden.size) return setHidden(gone);
    }
    const fit = () => {
      const { items, hidden } = now.current;
      const bar = items.filter((item) => !item.menu);
      const shown = bar.filter((item) => !hidden.has(keyOf(item)));
      let changed = false;
      shown.forEach((item, index) => {
        const button = node.children[index];
        const width = button && widthOf(button);
        if (!width) return;
        const old = widths.current.get(keyOf(item));
        if (old !== undefined && Math.abs(old - width) > 0.5) changed = true;
        widths.current.set(keyOf(item), width);
      });
      // A font that came later changes those in the menu as well.
      if (changed && hidden.size) {
        measured.current = "";
        return setHidden(gone);
      }
      if (!node.clientWidth) return;
      const css = getComputedStyle(node);
      const gap = parseFloat(css.columnGap) || 0;
      const sizes = bar.map((item) => widths.current.get(keyOf(item)) ?? 0);
      const more = node.querySelector(":scope > .action-menu");
      // It is as wide as it is high, and as high as the buttons.
      const trigger = more
        ? widthOf(more)
        : Math.max(
            0,
            ...[...node.children].map((n) => (n as HTMLElement).offsetHeight),
          );
      const menu = items.length > bar.length;
      const all =
        sizes.reduce((sum, width) => sum + width + gap, menu ? trigger : -gap) +
        0.5;
      setTotal((old) => (old && Math.abs(old - all) < 0.5 ? old : all));
      // The first time it only learns how wide all of them are.
      if (total === undefined) return;
      const kept = fittingActions(
        sizes,
        bar.map((item) => item.variant === "solid"),
        widthOf(node),
        gap,
        trigger,
        menu,
      );
      const next = bar.filter((_, index) => !kept[index]).map(keyOf);
      if (next.length !== hidden.size || next.some((key) => !hidden.has(key)))
        setHidden(new Set(next));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    return () => observer.disconnect();
  }, [line, signature, hidden, total]);
  const inMenu = items.filter((item) => item.menu || hidden.has(keyOf(item)));
  return (
    <div
      role="group"
      {...props}
      className={`${styles.actions} ${className}`}
      data-nox-actions=""
    >
      <div ref={line} className={styles.line} style={{ inlineSize: total }}>
        {items
          .filter((item) => !inMenu.includes(item))
          .map((item) => {
            const shared = {
              variant: item.variant ?? "outline",
              danger: item.danger,
              size,
            };
            const content = (
              <>
                {item.icon}
                {item.label}
              </>
            );
            return item.href !== undefined ? (
              <ButtonAnchor
                key={keyOf(item)}
                {...shared}
                href={item.href}
                aria-disabled={item.disabled || undefined}
                onClick={(event) => item.onClick?.(event.currentTarget)}
              >
                {content}
              </ButtonAnchor>
            ) : (
              <Button
                key={keyOf(item)}
                {...shared}
                disabled={item.disabled}
                onClick={(event) => item.onClick?.(event.currentTarget)}
              >
                {content}
              </Button>
            );
          })}
        {inMenu.length > 0 && (
          <ActionMenu
            label={menuLabel ?? t("More actions")}
            variant="outline"
            size={size}
            items={inMenu.map((item) => ({
              label: item.label,
              icon: item.icon,
              danger: item.danger,
              disabled: item.disabled,
              run: (trigger) => {
                const result = item.onClick?.(trigger);
                if (item.href !== undefined) follow(item.href, trigger);
                return result;
              },
            }))}
          />
        )}
      </div>
    </div>
  );
}
