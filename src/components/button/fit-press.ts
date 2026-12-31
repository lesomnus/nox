/** A long label shrinks by 4px at most, and not by a share of its length. */
export function fitPress(element: HTMLElement) {
  const longest = Math.max(element.clientWidth, element.clientHeight);
  element.style.setProperty(
    "--press-scale",
    String(Math.max(0.95, 1 - 4 / (longest || 1))),
  );
}

/** For the label of a button or a link that is about to be pressed. */
export function fitPressOf(control: Element) {
  const content = control.querySelector<HTMLElement>(".button-content");
  if (!content) return;
  const inner = content.dataset.pressTarget;
  const element = inner ? content.querySelector<HTMLElement>(inner) : content;
  if (element) fitPress(element);
}

let listening = false;
/**
 * Measure when a press starts. An observer for every button measures all of
 * them after each change of a long list, and lays the list out twice. One
 * listener for the document, because a page can have hundreds of buttons.
 */
export function fitPresses() {
  if (listening) return;
  listening = true;
  const fit = ({ target }: Event) => {
    const control = target instanceof Element && target.closest("button, a");
    if (control) fitPressOf(control);
  };
  document.addEventListener("pointerdown", fit, true);
  document.addEventListener("keydown", fit, true);
}
