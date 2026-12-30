import { suitsOf } from "../../../../tooling/catalog";
import { insertAtSelection, insertTarget } from "../canvas/edits";
import { Glyph } from "../icons";
import {
  getState,
  layerById,
  layersOf,
  nameOfLayer,
  onSelection,
  setState,
  useStudio,
} from "../state/store";
import { pathTo } from "../state/tree";
import {
  catalogName,
  fitsRoot,
  homeless,
  isFull,
  refusalOfNew,
} from "../state/nesting";
import { insertShown } from "../state/overlays";
import { meansColumn, partHome } from "../state/table";
import { addsNox, ranked, restItems, type Item } from "./components";
import { Finder } from "./finder";

/** Add a component next to the selection, or at a place chosen on the canvas. */
export function QuickInsert() {
  const open = useStudio((s) => s.dialog === "insert");
  const layers = useStudio(layersOf);
  const at = useStudio((s) => s.insertAt);
  const target = useStudio((s) =>
    s.insertAt ? layerById(s, s.insertAt.parent) : insertTarget(),
  );
  // Offer what fits the selection or one of the containers around it, the closest one first.
  const { selected } = getState();
  const from = at
    ? target?.id
    : (layerById(getState(), selected) ?? target)?.id;
  const around = !from
    ? []
    : at
      ? [target!]
      : pathTo(layers, from).slice().reverse();
  // What a place is made for comes first there.
  const suits = target ? suitsOf(catalogName(target), at?.slot) : [];
  return (
    <Finder
      open={open}
      title={
        target
          ? `Insert into ${nameOfLayer(target)}${at?.slot ? `, ${at.slot}` : ""}`
          : "Insert component"
      }
      label="Find a component"
      list="Components"
      placeholder="Row, text, button…"
      empty="No match here."
      onClose={() => setState({ dialog: undefined, insertAt: undefined })}
      find={(query) => {
        const found = [
          ...ranked(query),
          // Next to what is called the same.
          ...restItems(query).map((item) => ({ item, rank: 0 })),
        ]
          .map(({ item, rank }) => {
            const { name, component } = item;
            const slot = at?.slot;
            const homes = around.flatMap((l) => {
              const home = refusalOfNew(layers, l, name, slot)
                ? !slot && partHome(layers, l, name)
                : l;
              return home || [];
            });
            // One that is full comes last, as in `insertTarget`.
            const home =
              homes.find((l) => at || !isFull(layers, l, name)) ?? homes[0];
            const isFirst = !slot && fitsRoot(layers, name);
            const fits = !item.problem && (isFirst || !!home);
            const suit =
              home && home === target ? suits.indexOf(component) : -1;
            return {
              item,
              rank,
              home: isFirst ? target : home,
              fits,
              suit: suit < 0 ? suits.length : suit,
            };
          })
          // Somebody who looks for one by name should learn why it cannot be here.
          .filter(({ fits }) => fits || query.trim())
          // Never something else before what the query names.
          .sort(
            (a, b) =>
              a.rank - b.rank ||
              Number(b.fits) - Number(a.fits) ||
              a.suit - b.suit,
          )
          .map(({ item, home, fits }) => {
            const { name, label, component, description } = item;
            const elsewhere = home && home !== target;
            const place =
              home && !at?.slot && meansColumn(layers, home, name)
                ? "adds a column"
                : elsewhere && `into ${nameOfLayer(home)}`;
            const news = [place, addsNox(item)].filter(Boolean).join(", ");
            return {
              key: name,
              label,
              icon: <Glyph name={name} />,
              detail:
                news || (description ?? (label === component ? "" : component)),
              ...(!fits && { problem: item.problem ?? why(item) }),
              run: () =>
                at
                  ? insertShown(at.parent, name, at.index, at.slot)
                  : // The last edit may select something else in a moment.
                    onSelection(() => insertAtSelection(name)),
            };
          });
        // Enter takes the first one, so that has to be one that can go in. What the query names
        // stays right below it and says why it cannot.
        const first = found.findIndex(({ problem }) => !problem);
        if (first > 0) found.unshift(...found.splice(first, 1));
        return found;
      }}
    />
  );
  function why({ name, component }: Item) {
    return (
      (at?.slot ? undefined : homeless(layers, name)) ??
      (target && refusalOfNew(layers, target, name, at?.slot)) ??
      `${target ? nameOfLayer(target) : "This place"} cannot hold ${component}.`
    );
  }
}
