import { ActionMenu, useTheme, type ActionMenuGroup } from "@lesomnus/nox";
import { Glyph } from "../icons";
import { setState, useStudio, type Theme } from "../state/store";

/**
 * Studio and the screen can each be light or dark. Until it is set, the screen follows Studio, or
 * the page of an app that is always light or always dark.
 */
export function useThemeGroups(): ActionMenuGroup[] {
  const { preference, setPreference } = useTheme();
  const screen = useStudio((s) => s.screenTheme);
  const names: [Theme, string][] = [
    ["light", "Light"],
    ["dark", "Dark"],
  ];
  return [
    {
      label: "Studio theme",
      items: [["system", "System"] as const, ...names].map(
        ([value, label]) => ({
          label,
          checked: preference === value,
          run: () => void setPreference(value),
        }),
      ),
    },
    {
      label: "Screen theme",
      items: [
        {
          label: "Automatic",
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
