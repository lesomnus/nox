// Dimensions are previewed on the element itself. The next screen remounts it.
const px: Record<string, string> = {
  gap: "gap",
  padding: "padding",
  width: "width",
  height: "height",
  radius: "border-radius",
};
const tracks: Record<string, string> = {
  columns: "grid-template-columns",
  span: "grid-column",
  rowSpan: "grid-row",
};
let restore: (() => void) | undefined;
export const findNode = (id: string) =>
  document.querySelector<HTMLElement>(`.art [data-nox-node="${id}"]`);

export function clearPreview() {
  restore?.();
  restore = undefined;
}
export function preview(id: string, name: string, value: number | null) {
  clearPreview();
  const node = findNode(id);
  const prop = px[name] ?? tracks[name];
  if (!node || value === null || !prop) return;
  const before = node.style.getPropertyValue(prop);
  node.style.setProperty(
    prop,
    px[name]
      ? value + "px"
      : name === "columns"
        ? `repeat(${value},minmax(0,1fr))`
        : `span ${value}`,
  );
  restore = () => node.style.setProperty(prop, before);
}
