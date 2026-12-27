import { ActionMenu } from "@lesomnus/nox";
import { selectionActions, type Action } from "../state/actions";
import { setState, useStudio } from "../state/store";

/** What cannot be done now is disabled, with the reason right below. */
const explained = (items: Action[]) =>
  items.flatMap(({ problem, ...item }) =>
    problem
      ? [
          { ...item, disabled: true },
          {
            label: problem,
            className: "menu-reason",
            disabled: true,
            run: () => {},
          },
        ]
      : [item],
  );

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
        groups={selectionActions().map(({ label, items }) => ({
          label,
          items: explained(items),
        }))}
      />
    </div>
  );
}
