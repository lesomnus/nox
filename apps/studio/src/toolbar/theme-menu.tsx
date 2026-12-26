import { ActionMenu, useTheme, type ActionMenuGroup } from "@lesomnus/nox";
import { Glyph } from "../icons";
import { setState, useStudio, type Theme } from "../state/store";

/** Studio and the screen can each be light or dark. The screen follows Studio until it is set. */
export function useThemeGroups(): ActionMenuGroup[] {
  const { theme, setPreference } = useTheme();
  const screen = useStudio((s) => s.screenTheme);
  const names: [Theme, string][] = [
    ["light", "Light"],
    ["dark", "Dark"],
  ];
  return [
    {
      label: "Studio theme",
      items: names.map(([value, label]) => ({
        label,
        checked: theme === value,
        run: () => void setPreference(value),
      })),
    },
    {
      label: "Screen theme",
      items: [
        {
          label: "Same as Studio",
          checked: !screen,
          run: () => setState({ screenTheme: undefined }),
        },
        ...names.map(([value, label]) => ({
          label,
          checked: screen === value,
          run: () => setState({ screenTheme: value }),
        })),
      ],
    },
  ];
}
export function ThemeMenu() {
  const { theme } = useTheme();
  return (
    <ActionMenu
      label="Theme"
      triggerClassName="icon-button"
      triggerContent={<Glyph name={theme === "dark" ? "moon" : "sun"} />}
      groups={useThemeGroups()}
    />
  );
}
