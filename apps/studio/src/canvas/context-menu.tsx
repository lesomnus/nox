import { ActionMenu } from "@lesomnus/nox";
import { menuActions } from "../state/actions";
import { clearGuides, guidesShown, hasGuides } from "../state/guides";
import { setState, useStudio } from "../state/store";

/** The menu of a right click, on the canvas and in Layers. */
export function ContextMenu() {
  const at = useStudio((s) => s.menu);
  const count = useStudio((s) => s.selection.length);
  if (!at) return null;
  return (
    <div className="context-menu">
      <ActionMenu
        // A second right click opens it in the new place.
        key={`${at.x} ${at.y}`}
        label={count > 1 ? `${count} layers` : "Layer menu"}
        open
        onOpenChange={(open) => {
          if (!open) setState({ menu: undefined });
        }}
        position={() => ({ left: at.x, top: at.y })}
        motion={false}
        groups={[
          ...menuActions(),
          ...(guidesShown() && hasGuides()
            ? [
                {
                  label: "",
                  items: [{ label: "Clear guides", run: clearGuides }],
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
