import { expect, it } from "vitest";
import { adoptCatalog, type CatalogData } from "./adopt";
import { catalogData } from "./data";
import {
  componentNames,
  components,
  containers,
  infoOf,
  palette,
  paletteItem,
} from "./index";

it("takes over what another version of Nox offers", () => {
  const theirs = JSON.parse(JSON.stringify(catalogData())) as CatalogData;
  // Nothing changes with the same catalog.
  const before = JSON.stringify([componentNames, containers, palette]);
  adoptCatalog(theirs);
  expect(JSON.stringify([componentNames, containers, palette])).toBe(before);

  const data = theirs as unknown as {
    components: Record<string, unknown>[];
    presets: Record<string, unknown>[];
  };
  data.components = data.components.filter((c) => c.name !== "Grid");
  data.presets = data.presets.filter(
    (p) => p.name !== "Grid" && p.component !== "Grid",
  );
  data.components.push({
    name: "Carousel",
    container: true,
    open: true,
    text: false,
    fields: [{ name: "speed", kind: "number" }],
  });
  data.presets.push({
    id: "nox.carousel",
    name: "Carousel",
    template: "<{tag} speed={1} />",
  });
  adoptCatalog(theirs);
  expect(infoOf("Grid")).toBeUndefined();
  expect(componentNames).not.toContain("Grid");
  expect(paletteItem("Grid")).toBeUndefined();
  expect(palette.some((p) => p.component === ("Grid" as never))).toBe(false);
  expect(containers).toContain("Carousel");
  expect(components["Carousel" as "Stack"].props).toEqual({
    speed: { kind: "number" },
  });
  expect(paletteItem("Carousel")?.snippet("C")).toBe("<C speed={1} />");
  // What only this version knows stays.
  expect(components.Dialog.slots).not.toEqual({});
});
