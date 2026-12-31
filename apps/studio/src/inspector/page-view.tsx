import { Button } from "@lesomnus/nox";
import { useMeasured } from "../canvas/dom";
import { useApp } from "../state/app";
import { viewOfPage } from "../state/lead";
import { editComponent } from "../state/screens";
import { getState, nameOfLayer, useStudio } from "../state/store";

/** Leads from a page that only gets data to the component that shows it. */
export function PageView() {
  useApp();
  useStudio((s) => s.model);
  const component = useStudio((s) => s.component);
  const id = useMeasured(() => viewOfPage(getState().model)?.id ?? "");
  const view = viewOfPage(getState().model);
  if (component || !view || !id) return null;
  const name = nameOfLayer(view);
  return (
    <section className="inspector-section" aria-label="View of the page">
      <h3>What this page shows is in {name}</h3>
      <Button
        type="button"
        variant="solid"
        onClick={() => void editComponent(view.id)}
      >
        Edit {name}
      </Button>
      <p className="inspector-hint">
        It opens with the data that the page has now. A double-click on the page
        goes there as well.
      </p>
    </section>
  );
}
