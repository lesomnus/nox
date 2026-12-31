import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { DrawerSideContext } from "./drawer-context";
import { leaveModal, stopLeaving } from "../dialog-surface/modal";
import styles from "./drawer.module.css";

export type DrawerSide = "left" | "right" | "top" | "bottom";
export type DrawerPresentation = "drawer" | "page-sheet";
export type DrawerPanel = {
  id: string;
  children: ReactNode;
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
};
export type DrawerProps = Omit<ComponentProps<"dialog">, "open" | "onClose"> & {
  open: boolean;
  onClose: () => void;
  /** Called after exit, or if a visible drawer is unmounted. */
  onClosed?: () => void;
  /** A page sheet fills the viewport from the bottom and scales the page behind it. */
  presentation?: DrawerPresentation;
  side?: DrawerSide;
  /** Numbers are pixels; CSS lengths and percentages are also supported. */
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  /** Cross-axis alignment when the card does not fill the available space. */
  align?: "start" | "center" | "end";
  inset?: number | string;
  /** Bounds the overlay. Uses the viewport when omitted. */
  container?: HTMLElement | null;
  /** False leaves controls outside the container interactive. Defaults to true. */
  modal?: boolean;
  /** Optional panels that share one overlay and transition when selection changes. */
  panels?: readonly DrawerPanel[];
  activePanel?: string;
  dismissible?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  classNames?: Partial<Record<"frame" | "backdrop", string>>;
};

const length = (value: number | string | undefined) =>
  typeof value === "number" ? `${value}px` : value;

const inertContainers = new WeakMap<
  HTMLElement,
  { count: number; wasInert: boolean }
>();

function disableContainer(container: HTMLElement) {
  const lock = inertContainers.get(container) ?? {
    count: 0,
    wasInert: container.inert,
  };
  lock.count++;
  inertContainers.set(container, lock);
  container.inert = true;
  return () => {
    lock.count--;
    if (lock.count === 0) {
      container.inert = lock.wasInert;
      inertContainers.delete(container);
    }
  };
}

function frameExitAnimations(root: HTMLElement) {
  return Array.from(root.querySelectorAll("[data-drawer-motion]")).flatMap(
    (element) =>
      element
        .getAnimations()
        .filter(
          (animation) =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "opacity",
        ),
  );
}

/** Directional drawer placement and motion, independent of the card rendered inside. */
export function Drawer({
  open,
  onClose,
  onClosed,
  presentation = "drawer",
  side: drawerSide = "right",
  width,
  height,
  align = "center",
  inset,
  container: drawerContainer,
  modal: drawerModal = true,
  panels,
  activePanel,
  dismissible = true,
  initialFocus,
  restoreFocus = true,
  classNames = {},
  className = "",
  children,
  style,
  ref,
  onCancel,
  onPointerDown,
  onClick,
  onKeyDown,
  ...props
}: DrawerProps) {
  const pageSheet = presentation === "page-sheet";
  const side = pageSheet ? "bottom" : drawerSide;
  const container = pageSheet ? undefined : drawerContainer;
  const modal = pageSheet || drawerModal;
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const lifecycle = useRef(0);
  const presence = useRef(0);
  const origin = useRef<HTMLElement | null>(null);
  const selectedPanel = activePanel ?? panels?.[0]?.id;
  const previousPanel = useRef(selectedPanel);
  const [present, setPresent] = useState(open);
  const visible = open || present;
  const latest = useRef({ onClosed, initialFocus, restoreFocus });
  useLayoutEffect(() => {
    latest.current = { onClosed, initialFocus, restoreFocus };
  });

  useLayoutEffect(() => {
    if (!open) return;
    const generation = ++lifecycle.current;
    const node = dialog.current!;
    origin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    // Portals leave the host's typography scope. Preserve its text appearance,
    // following the same convention as MenuSurface rather than resetting it.
    const typography = getComputedStyle(
      container ?? origin.current ?? document.body,
    );
    for (const property of [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "fontVariant",
      "fontFeatureSettings",
      "fontVariationSettings",
      "letterSpacing",
      "lineHeight",
    ] as const) {
      if (style?.[property] === undefined)
        node.style[property] = typography[property];
    }
    stopLeaving(node);
    if (modal) node.showModal();
    else if (!node.open) node.show();
    const target = latest.current.initialFocus?.current;
    if (target && node.contains(target)) target.focus({ preventScroll: true });
    return () => {
      const restore =
        modal ||
        node.contains(document.activeElement) ||
        document.activeElement === document.body;
      const opener = origin.current;
      // A nonmodal drawer never took the keys of the page.
      if (modal) leaveModal(node);
      // StrictMode may immediately attach the same modal again.
      queueMicrotask(() => {
        if (lifecycle.current !== generation) return;
        if (restore && latest.current.restoreFocus && opener?.isConnected)
          opener.focus({ preventScroll: true });
      });
    };
  }, [open, modal]);

  useLayoutEffect(() => {
    if (!visible) return;
    const generation = ++presence.current;
    const node = dialog.current!;
    return () => {
      if (node.open) node.close();
      queueMicrotask(() => {
        if (presence.current === generation) latest.current.onClosed?.();
      });
    };
  }, [visible]);

  useLayoutEffect(() => {
    if (!visible || !pageSheet) return;
    const body = document.body;
    const origin = "--nox-page-sheet-scroll-origin";
    const position = () => {
      body.style.setProperty(
        origin,
        `${Math.max(0, window.scrollY - body.offsetTop)}px`,
      );
    };
    position();
    window.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
      if (
        !body.querySelector(
          ':scope > [data-drawer-presentation="page-sheet"]:modal',
        )
      ) {
        body.style.removeProperty(origin);
      }
    };
  }, [visible, pageSheet]);

  useLayoutEffect(() => {
    if (previousPanel.current === selectedPanel) return;
    previousPanel.current = selectedPanel;
    if (!open || !panels) return;
    const node = dialog.current!;
    const frame = node.querySelector<HTMLElement>(
      '[data-drawer="frame"][data-closing="false"]',
    );
    if (!frame) return;
    const focused = document.activeElement;
    if (
      !modal &&
      focused instanceof HTMLElement &&
      focused !== document.body &&
      !node.contains(focused)
    ) {
      origin.current = focused;
    }
    const target = initialFocus?.current;
    (target && frame.contains(target) ? target : frame).focus({
      preventScroll: true,
    });
  }, [initialFocus, modal, open, panels, selectedPanel]);

  useLayoutEffect(() => {
    if (open && !modal && container) return disableContainer(container);
  }, [container, modal, open]);

  useEffect(() => {
    if (modal || !open || !dismissible) return;
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector("dialog:modal")
      )
        return;
      const drawers = document.querySelectorAll(
        '[data-drawer="root"][data-modal="false"][data-closing="false"]',
      );
      if (drawers[drawers.length - 1] !== dialog.current) return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [dismissible, modal, onClose, open]);

  useLayoutEffect(() => {
    if (!visible || !container) return;
    const node = dialog.current!;
    const position = () => {
      const bounds = container.getBoundingClientRect();
      const left = Math.max(0, bounds.left);
      const top = Math.max(0, bounds.top);
      Object.assign(node.style, {
        inset: "auto",
        left: `${left}px`,
        top: `${top}px`,
        width: `${Math.max(0, Math.min(innerWidth, bounds.right) - left)}px`,
        height: `${Math.max(0, Math.min(innerHeight, bounds.bottom) - top)}px`,
      });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(container);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      for (const property of ["inset", "left", "top", "width", "height"])
        node.style.removeProperty(property);
    };
  }, [container, visible]);

  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    if (!present) return;
    let canceled = false;
    const animations = [
      ...frameExitAnimations(dialog.current!),
      ...backdrop.current!.getAnimations(),
    ];
    // Wait only for our own exit, not animations in caller-provided content.
    void Promise.all(animations.map((a) => a.finished.catch(() => {}))).then(
      () => {
        if (!canceled) setPresent(false);
      },
    );
    return () => {
      canceled = true;
    };
  }, [open, present]);

  if (!visible) return null;
  return createPortal(
    <dialog
      {...props}
      ref={(node) => {
        dialog.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
      }}
      tabIndex={-1}
      className={`${styles.overlay} ${className}`}
      data-drawer="root"
      data-drawer-presentation={presentation}
      data-side={side}
      data-align={align}
      data-modal={modal}
      data-closing={!open}
      aria-hidden={!open || undefined}
      // A closing modal still covers the page. Its frames are inert.
      inert={!open && !modal}
      style={
        {
          "--drawer-width": length(width),
          "--drawer-height": length(height),
          "--drawer-inset": length(inset),
          ...style,
        } as CSSProperties
      }
      onClose={(event) => {
        // Leaving the modal state closes the native dialog too.
        if (
          open &&
          event.currentTarget.isConnected &&
          !event.currentTarget.open
        )
          onClose();
      }}
      onCancel={(event) => {
        onCancel?.(event);
        const canceled = event.defaultPrevented;
        event.preventDefault();
        if (!canceled && dismissible && open) onClose();
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        outside.current =
          !event.defaultPrevented &&
          (event.target === backdrop.current ||
            event.target === event.currentTarget);
      }}
      onClick={(event) => {
        onClick?.(event);
        const dismiss = outside.current;
        outside.current = false;
        if (
          !event.defaultPrevented &&
          dismiss &&
          open &&
          dismissible &&
          (event.target === backdrop.current ||
            event.target === event.currentTarget)
        )
          onClose();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!modal) return;
        event.stopPropagation();
        if (event.defaultPrevented || event.key !== "Tab") return;
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]',
          ),
        ).filter(
          (node) =>
            (node.tabIndex >= 0 ||
              (node.isContentEditable && !node.hasAttribute("tabindex"))) &&
            !node.matches(":disabled") &&
            !node.closest("[inert]") &&
            node.getClientRects().length &&
            getComputedStyle(node).visibility !== "hidden",
        );
        const first = controls[0];
        const last = controls.at(-1);
        if (
          !first ||
          document.activeElement === event.currentTarget ||
          document.activeElement === (event.shiftKey ? first : last)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus({ preventScroll: true });
          if (!first) event.currentTarget.focus({ preventScroll: true });
        }
      }}
    >
      <div
        ref={backdrop}
        className={`${styles.backdrop} ${classNames.backdrop ?? ""}`}
        data-drawer="backdrop"
        aria-hidden="true"
      />
      {panels ? (
        panels.map((panel) => (
          <DrawerFrame
            key={panel.id}
            side={side}
            open={open && panel.id === selectedPanel}
            className={classNames.frame}
            width={panel.width}
            height={panel.height}
          >
            {panel.children}
          </DrawerFrame>
        ))
      ) : (
        <DrawerFrame side={side} open={open} className={classNames.frame}>
          {children}
        </DrawerFrame>
      )}
    </dialog>,
    document.body,
  );
}

export type PageSheetProps = Omit<
  DrawerProps,
  "presentation" | "side" | "width" | "height" | "align" | "container" | "modal"
>;

/** A modal surface that rises from the bottom with the current page behind it. */
export function PageSheet(props: PageSheetProps) {
  return <Drawer {...props} presentation="page-sheet" />;
}

function DrawerFrame({
  open,
  side,
  className = "",
  width,
  height,
  children,
}: {
  open: boolean;
  side: DrawerSide;
  className?: string;
  width?: DrawerPanel["width"];
  height?: DrawerPanel["height"];
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);

  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    if (!present) return;
    let canceled = false;
    void Promise.allSettled(
      frameExitAnimations(frame.current!).map(
        (animation) => animation.finished,
      ),
    ).then(() => {
      if (!canceled) setPresent(false);
    });
    return () => {
      canceled = true;
    };
  }, [open, present]);

  if (!open && !present) return null;
  const size = {
    ...(width === undefined ? {} : { "--drawer-width": length(width) }),
    ...(height === undefined ? {} : { "--drawer-height": length(height) }),
  } as CSSProperties;

  return (
    <div className={styles.positioner} data-closing={!open}>
      <div
        ref={frame}
        className={`${styles.frame} ${className}`}
        data-drawer="frame"
        data-closing={!open}
        inert={!open}
        aria-hidden={!open || undefined}
        tabIndex={-1}
        style={size}
      >
        <DrawerSideContext.Provider value={side}>
          <div
            className={styles.content}
            data-drawer-content=""
            data-drawer-motion=""
          >
            {children}
          </div>
        </DrawerSideContext.Provider>
      </div>
    </div>
  );
}
