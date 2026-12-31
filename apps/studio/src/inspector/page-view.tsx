import { Button } from "@lesomnus/nox";
import { useMeasured } from "../canvas/dom";
import { useApp } from "../state/app";
import { viewOfPage, viewsOfPage } from "../state/lead";
import { editBeside, editComponent } from "../state/screens";
import { nameOfLayer, useStudio } from "../state/store";

const listed = (names: readonly string[]) =>
  names.join(", ").replace(/, ([^,]*)$/, " and $1");

/** Leads from a page that only gets data to the components that show it, and from one to the next. */
export function PageView() {
  useApp();
  useStudio((s) => s.model);
  useStudio((s) => s.component);
  const beside = useStudio((s) => s.opening?.beside);
  const all = () => {
    const views = viewsOfPage();
    const view = viewOfPage();
    return views.length || !view ? views : [view];
  };
  useMeasured(() =>
    all()
      .map((l) => l.id)
      .join(),
  );
  const views = all();
  if (beside?.length)
    return (
      <section className="inspector-section" aria-label="Views of the page">
        <h3>The page also shows {listed(beside)}</h3>
        {beside.map((name) => (
          <Button
            key={name}
            type="button"
            variant="outline"
            onClick={() => void editBeside(name)}
          >
            Edit {name}
          </Button>
        ))}
      </section>
    );
  if (!views.length) return null;
  const names = views.map(nameOfLayer);
  return (
    <section className="inspector-section" aria-label="View of the page">
      <h3>What this page shows is in {listed(names)}</h3>
      {views.map((view, i) => (
        <Button
          key={view.id}
          type="button"
          variant={i ? "outline" : "solid"}
          onClick={() => void editComponent(view.id)}
        >
          Edit {names[i]}
        </Button>
      ))}
      <p className="inspector-hint">
        It opens with the data that the page has now. A double-click on the page
        goes there as well.
      </p>
    </section>
  );
}
