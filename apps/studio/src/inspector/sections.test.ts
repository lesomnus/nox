import { expect, it } from "vitest";
import {
  components,
  infoOf,
  type Layer,
  type Property,
} from "../../../../tooling/catalog";
import { isRare, sectionOf } from "./sections";

const layerOf = (name: string, more: Partial<Layer> = {}) =>
  ({ name, fields: [], ...more }) as unknown as Layer;
const fieldOf = (name: string, spec: object) => ({ ...spec, name }) as Property;
/** Where the properties of a component are, with a star at those behind "More". */
function groupsOf(name: string) {
  const layer = layerOf(name);
  const groups: Record<string, string> = {};
  for (const [prop, spec] of Object.entries(infoOf(name)!.props)) {
    if (prop === "data-nox-name") continue;
    const field = fieldOf(prop, spec);
    const section = sectionOf(layer, field);
    const said = `${prop}${isRare(layer, field) ? "*" : ""}`;
    groups[section] = [groups[section], said].filter(Boolean).join(" ");
  }
  return groups;
}

it("groups what a component shows, how it looks and what it does", () => {
  const names =
    "Badge Stat EmptyState Alert List ListItem MediaCard PageHeader SwitchField CheckboxField DangerZone DangerZoneRow";
  expect(
    Object.fromEntries(names.split(" ").map((name) => [name, groupsOf(name)])),
  ).toMatchInlineSnapshot(`
    {
      "Alert": {
        "Appearance": "tone",
        "Content": "title dismissLabel",
      },
      "Badge": {
        "Appearance": "tone size dot",
      },
      "CheckboxField": {
        "Behavior": "defaultChecked* disabled indeterminate* value* required* form*",
        "Content": "label description name",
      },
      "DangerZone": {
        "Accessibility": "aria-label aria-labelledby*",
        "Behavior": "titleAs*",
        "Content": "title description",
      },
      "DangerZoneRow": {
        "Content": "label description",
      },
      "EmptyState": {
        "Appearance": "size",
        "Behavior": "titleAs*",
        "Content": "title description",
      },
      "List": {
        "Accessibility": "aria-label aria-labelledby*",
        "Appearance": "size dividers",
        "Behavior": "pending*",
        "Content": "empty error",
      },
      "ListItem": {
        "Appearance": "truncate align",
        "Behavior": "target* disabled value*",
        "Content": "title description metadata href",
      },
      "MediaCard": {
        "Behavior": "titleAs* target* disabled",
        "Content": "title src alt description metadata href",
        "Size": "ratio",
      },
      "PageHeader": {
        "Behavior": "titleAs* titleId*",
        "Content": "title description metadata",
        "Layout": "collapseAt",
      },
      "Stat": {
        "Appearance": "tone variant",
        "Behavior": "pending* target* pressed*",
        "Content": "label value unit delta direction description href",
      },
      "SwitchField": {
        "Appearance": "variant",
        "Behavior": "disabled pending* checked*",
        "Content": "label description",
      },
    }
  `);
});

it("shows every property that is set", () => {
  for (const name of Object.keys(components))
    for (const [prop, spec] of Object.entries(infoOf(name)!.props))
      for (const set of [{ value: "x" }, { parts: [] }, { locked: "code" }])
        expect(
          isRare(layerOf(name), { ...fieldOf(prop, spec), ...set }),
          `${name}.${prop}`,
        ).toBe(false);
});

it("puts the texts of a component of the app together", () => {
  const layer = layerOf("StatCard", { project: "src/stat-card.tsx#StatCard" });
  const at = (name: string, spec: object) =>
    sectionOf(layer, fieldOf(name, spec));
  for (const name of ["label", "value", "subtitle"])
    expect(at(name, { kind: "text" }), name).toBe("Content");
  expect(at("value", { kind: "number" })).toBe("Content");
  expect(at("tone", { kind: "choice", options: ["good", "bad"] })).toBe(
    "Appearance",
  );
  expect(at("mode", { kind: "choice", options: ["a", "b"] })).toBe("Behavior");
  expect(at("userId", { kind: "text" })).toBe("Behavior");
  expect(at("open", { kind: "boolean" })).toBe("Behavior");
});
