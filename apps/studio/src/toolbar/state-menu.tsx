import { ActionMenu, type ActionMenuGroup } from "@lesomnus/nox";
import { fitWhenLoaded } from "../canvas/view";
import { appInfo } from "../state/app";
import { compareStates, showPreview, statesOf } from "../state/preview-states";
import { setState, shownPreview, useStudio } from "../state/store";

export function toggleCompareStates() {
  compareStates();
  // After the frames are there.
  requestAnimationFrame(fitWhenLoaded);
}

/** The situations in which the canvas can show the screen, if the screen has any. */
export function useStateGroup(): ActionMenuGroup | undefined {
  const states = useStudio(statesOf);
  const shown = useStudio((s) => shownPreview(s)?.name);
  const several = useStudio((s) => !!s.frameStates);
  const takes = useStudio(
    (s) => !s.component && !!appInfo().screenProps?.[s.model.file]?.length,
  );
  if (!states.length && !takes) return;
  return {
    label: "Preview state",
    items: [
      {
        label: "As set up",
        checked: shown === undefined,
        run: () => showPreview(""),
      },
      ...states.map(({ name }) => ({
        label: name,
        checked: name === shown,
        run: () => showPreview(name),
      })),
      {
        label: "Compare states",
        checked: several,
        disabled: !states.length,
        run: toggleCompareStates,
      },
      { label: "Edit states…", run: () => setState({ dialog: "states" }) },
    ],
  };
}

export function StateMenu() {
  const group = useStateGroup();
  const shown = useStudio((s) => shownPreview(s)?.name);
  return (
    group && (
      <ActionMenu
        label={`Preview state: ${shown ?? "as set up"}`}
        triggerClassName="preview-state"
        triggerContent={<span>{shown ?? "As set up"}</span>}
        groups={[group]}
      />
    )
  );
}
