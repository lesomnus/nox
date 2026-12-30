/*
 * The keyboard in Properties. Tab goes from field to field, so that a row of values can be typed
 * without looking. The buttons that belong to a field or a section, such as Reset, the unit or
 * More, are not on that way. The right arrow key leads to them from a field, and Left back.
 */
const group = ".color-panel,.sheet-rule,.inspector-section";
/** The arrow keys choose another one there. */
const isRadio = (node: Element) => node.matches("[type=radio],[role=radio]");
const isMode = (node: Element) =>
  isRadio(node) && !!node.closest(".field")?.querySelector(".number input");
const isField = (node: Element) =>
  // How a size is found, such as Hug, belongs to the number next to it.
  (node.matches("input,textarea,select,[role=radio]") && !isMode(node)) ||
  // The menu of a value is a field. The one for the unit of a number is not.
  (node.matches("[aria-haspopup=listbox]") && !node.closest(".number"));

/** What Tab could reach, in the order of the page. */
function controlsIn(root: Element) {
  const all = [
    ...root.querySelectorAll<HTMLElement>(
      "a[href],button,input,textarea,select,[tabindex]",
    ),
  ].filter(
    (node) =>
      node.tabIndex >= 0 &&
      !node.matches(":disabled") &&
      node.checkVisibility(),
  );
  // One radio stands for its group.
  return all.filter((node) => {
    if (!(node instanceof HTMLInputElement) || node.type !== "radio")
      return true;
    const same = all.filter(
      (n): n is HTMLInputElement =>
        n instanceof HTMLInputElement &&
        n.type === "radio" &&
        n.name === node.name,
    );
    return node === (same.find((n) => n.checked) ?? same[0]);
  });
}
/** The buttons that only the arrow keys reach, by the group that they are in. */
function asideIn(controls: readonly HTMLElement[]) {
  const aside = new Map<Element, HTMLElement[]>();
  for (const node of controls) {
    const own = node.closest(group);
    if (!own || aside.has(own)) continue;
    const inside = controls.filter((n) => n.closest(group) === own);
    // Without a field to come from, Tab has to go to the buttons.
    const leads = inside.some((n) => isField(n) && !isRadio(n));
    aside.set(own, leads ? inside.filter((n) => !isField(n)) : []);
  }
  return aside;
}

/** The field that somebody left for its buttons. */
let from: HTMLElement | undefined;
function go(e: React.KeyboardEvent, to: HTMLElement) {
  e.preventDefault();
  to.focus();
  if (to instanceof HTMLInputElement || to instanceof HTMLTextAreaElement)
    to.select();
}

export function walk(e: React.KeyboardEvent<HTMLElement>) {
  const root = e.currentTarget;
  const target = e.target as HTMLElement;
  if (e.defaultPrevented || e.nativeEvent.isComposing) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // The events of a menu or a dialog arrive here as well.
  if (!root.contains(target)) return;
  if (e.key === "Tab") {
    const controls = controlsIn(root);
    const aside = new Set([...asideIn(controls).values()].flat());
    const way = controls.filter((n) => !aside.has(n));
    if (e.shiftKey) way.reverse();
    const side = e.shiftKey
      ? Node.DOCUMENT_POSITION_PRECEDING
      : Node.DOCUMENT_POSITION_FOLLOWING;
    const next = way.find(
      (n) => target.compareDocumentPosition(n) & side && !target.contains(n),
    );
    // After the last one, the browser goes on with the rest of the page.
    if (next) go(e, next);
    return;
  }
  if (e.shiftKey || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
  const own = target.closest(group);
  const buttons = own && asideIn(controlsIn(root)).get(own);
  if (!own || !buttons?.length) return;
  // Those of the same row come first.
  const rowOf = (field: HTMLElement | undefined) => {
    const row = field?.closest(".field");
    const near = buttons.filter((n) => row?.contains(n));
    return [...near, ...buttons.filter((n) => !near.includes(n))];
  };
  if (isField(target)) {
    if (e.key === "ArrowLeft" || isRadio(target)) return;
    if (
      (target instanceof HTMLInputElement && target.type !== "checkbox") ||
      target instanceof HTMLTextAreaElement
    ) {
      const { value, selectionStart, selectionEnd } = target;
      const atEnd =
        selectionStart === value.length && selectionEnd === value.length;
      if (!atEnd || e.repeat || target.dataset.idle === "false") return;
    }
    from = target;
    return go(e, rowOf(target)[0]);
  }
  // From the first of several radios the arrow leads back, and else to another one of them.
  if (!buttons.includes(target)) return;
  if (isRadio(target)) {
    const all = [
      ...(target
        .closest("[role=radiogroup]")
        ?.querySelectorAll<HTMLElement>("[type=radio],[role=radio]") ?? []),
    ];
    const edge = e.key === "ArrowLeft" ? all[0] : all.at(-1);
    if (target !== edge) return;
  }
  if (!from?.isConnected || !own.contains(from)) from = undefined;
  const order = rowOf(from);
  const at = order.indexOf(target);
  const to = e.key === "ArrowRight" ? order[at + 1] : (order[at - 1] ?? from);
  if (to) go(e, to);
}
