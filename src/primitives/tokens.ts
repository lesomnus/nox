/**
 * Token names accepted by the primitives and the CSS they resolve to. This is
 * plain data without React or styles. An editor can list the names and read
 * the value in effect by resolving the CSS against a rendered element.
 */
export const themeTokens = {
  space: {
    xs: "calc(var(--ui-space, 4px) * 1)",
    sm: "calc(var(--ui-space, 4px) * 2)",
    md: "calc(var(--ui-space, 4px) * 3)",
    lg: "calc(var(--ui-space, 4px) * 4)",
    xl: "calc(var(--ui-space, 4px) * 6)",
    "2xl": "calc(var(--ui-space, 4px) * 8)",
    "3xl": "calc(var(--ui-space, 4px) * 12)",
    "4xl": "calc(var(--ui-space, 4px) * 16)",
  },
  color: {
    text: "var(--ui-shade-237)",
    value: "var(--ui-text-value)",
    muted: "var(--ui-muted)",
    subtle: "var(--ui-shade-136)",
    brand: "var(--ui-brand-color)",
    info: "var(--ui-info-color)",
    success: "var(--ui-pin-input-success-color)",
    warning: "var(--ui-warning-color)",
    danger: "var(--ui-action-error-color)",
    canvas: "var(--ui-shade-16)",
    surface: "var(--ui-section-background)",
    raised: "var(--ui-shade-40)",
    field: "var(--ui-form-control-background)",
    selected: "var(--ui-selected)",
    line: "var(--ui-shade-48)",
    "line-strong": "var(--ui-shade-72)",
  },
  radius: {
    xs: "var(--ui-control-inset)",
    sm: "var(--ui-space)",
    md: "var(--ui-pin-input-radius)",
    lg: "var(--ui-section-radius)",
    xl: "var(--ui-dialog-radius)",
    full: "9999px",
  },
  fontSize: {
    xs: "var(--ui-table-font-size)",
    sm: "var(--ui-date-picker-font-size)",
    md: "0.875rem",
    lg: "var(--ui-section-heading-font-size)",
    xl: "1.25rem",
    "2xl": "1.5rem",
  },
  font: {
    sans: "var(--ui-font-sans)",
    mono: "var(--ui-font-mono)",
  },
  iconSize: {
    sm: "var(--ui-icon-size-small)",
    md: "16px",
    lg: "var(--ui-icon-size)",
  },
} as const;

export type ThemeTokenKind = keyof typeof themeTokens;
export type ThemeToken<K extends ThemeTokenKind> =
  keyof (typeof themeTokens)[K];

// Keeps token names in completions while accepting any CSS value.
type Css = string & {};
/** Pixels, a token name or any CSS length. */
export type Spacing = number | ThemeToken<"space"> | Css;
export type ColorValue = ThemeToken<"color"> | Css;
export type RadiusValue = number | ThemeToken<"radius"> | Css;
export type FontSizeValue = number | ThemeToken<"fontSize"> | Css;

/** Resolve a token name or a raw value. Numbers are CSS pixels. */
export function tokenValue(
  kind: ThemeTokenKind,
  value: string | number | undefined,
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return `${value}px`;
  const names: Readonly<Record<string, string>> = themeTokens[kind];
  return Object.hasOwn(names, value) ? names[value] : value;
}

/** Multiples of `--ui-space` for each spacing token. */
export const spacing = {
  xs: 1,
  sm: 2,
  md: 3,
  lg: 4,
  xl: 6,
  "2xl": 8,
  "3xl": 12,
  "4xl": 16,
} as const;

/** Resolve a spacing prop to a CSS value. */
export function space(value?: Spacing) {
  return typeof value === "string" ? tokenValue("space", value) : value;
}
