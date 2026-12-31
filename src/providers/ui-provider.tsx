import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  type ReactNode,
} from "react";
import {
  detectEffects,
  requestEffects,
  type EffectsPreference,
} from "../effects/effects-store";

export type { EffectsLevel, EffectsPreference } from "../effects/effects-store";

export type UIMessage =
  | "Show comment actions"
  | "Comment actions"
  | "Hide replies"
  | "1 reply"
  | "{count} replies"
  | "React"
  | "React with {reaction}"
  | "Scroll reactions"
  | "Formatting"
  | "Daily activity"
  | "Activity intensity"
  | "Less"
  | "More"
  | "Search"
  | "Search options"
  | "Search results"
  | "Close search"
  | "Result {current} of {count}"
  | "Image preview"
  | "Drag to move the image when zoomed in."
  | "Loading image…"
  | "The image could not be loaded."
  | "Image zoom"
  | "Choose date"
  | "Calendar for {label}"
  | "Previous month"
  | "Next month"
  | "Today"
  | "Filter by {label}"
  | "Clear"
  | "Apply"
  | "Clear date"
  | "Done"
  | "{count} selected"
  | "Choose a start date"
  | "Choose an end date"
  | "This selection is unavailable."
  | "Search {label}"
  | "Scroll {label} choices"
  | "Scroll {label}"
  | "No matches"
  | "Recently selected"
  | "Loading…"
  | "Could not load choices"
  | "Clear {label}"
  | "Cancel"
  | "Confirm"
  | "Working…"
  | "Action failed"
  | "Dismiss error"
  | "Dismiss"
  | "Increase"
  | "Decrease"
  | "Notifications"
  | "Pages"
  | "Previous"
  | "Next"
  | "Page {page}"
  | "Page {page} of {count}"
  | "Breadcrumb"
  | "Choose file"
  | "Choose files"
  | "No file chosen"
  | "or drop it here"
  | "or drop them here"
  | "This kind of file is not accepted."
  | "Action failed. Please try again."
  | "Retry"
  | "Load more"
  | "Filters"
  | "Sort by"
  | "Ascending"
  | "Descending"
  | "More actions"
  | "Show details"
  | "Hide details"
  | "Scroll"
  | "Scroll horizontally"
  | "Card content"
  | "Resize both axes"
  | "Remaining"
  | "Date unavailable"
  | "Invalid date"
  | "Duration unavailable"
  | "{count} milliseconds"
  | "Color field"
  | "Hue"
  | "Opacity"
  | "Saturation"
  | "Brightness"
  | "Use Left and Right for saturation, Up and Down for brightness. Hold Shift for larger steps. Home selects white; End selects black."
  | "Loading comparison…"
  | "{label}: before"
  | "{label}: after"
  | "Edit {label}"
  | "{label} choices"
  | "Inherited: {value}"
  | "Reset to inherited value"
  | "{label} custom value"
  | "Terminal {number}"
  | "Terminal tabs"
  | "Close {name}"
  | "New terminal"
  | "Hide terminal"
  | "Workspace terminal"
  | "Resize terminal"
  | "Resize panes"
  | "Reconnect"
  | "Copied"
  | "Copy"
  | "Remove tag {tag}"
  | "About {label}"
  | "Copy failed"
  | "Clipboard access failed. Use the terminal context menu to copy.";
export type UITranslate = (
  message: UIMessage,
  values?: Record<string, string | number>,
) => string;
const english: UITranslate = (message, values = {}) =>
  message.replace(/\{(\w+)\}/g, (match, key) => String(values[key] ?? match));
const UIContext = createContext<{
  t: UITranslate;
  locale?: string;
  timeZone?: string;
}>({ t: english });

// Optional: components work with English defaults without a provider or app store.
export function UIProvider({
  translate = english,
  locale,
  timeZone,
  effects,
  children,
}: {
  translate?: UITranslate;
  locale?: string;
  /** An IANA name such as "Asia/Seoul". Without it dates are in the zone of the browser. */
  timeZone?: string;
  /**
   * How much Nox draws in the whole document. "reduced" has no ink on a press, no
   * blur behind a surface, no endless decoration and no opening and closing motion.
   * "off" has no feedback in motion either, such as a button that shrinks. Without it, or with "auto", it
   * is "full", or "reduced" without a graphics card.
   */
  effects?: EffectsPreference;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ t: translate, locale, timeZone }),
    [translate, locale, timeZone],
  );
  useLayoutEffect(() => {
    const release = effects && requestEffects(effects);
    detectEffects();
    return release;
  }, [effects]);
  useLayoutEffect(() => {
    // For the line breaks of a language, see styles in theme/language.css.
    const root = document.documentElement;
    if (!locale) return;
    const before = root.dataset.noxLanguage;
    root.dataset.noxLanguage = locale.split("-")[0]!.toLowerCase();
    return () => {
      if (before === undefined) delete root.dataset.noxLanguage;
      else root.dataset.noxLanguage = before;
    };
  }, [locale]);
  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
export function useUI() {
  return useContext(UIContext);
}
