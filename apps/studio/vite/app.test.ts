import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { componentNames } from "../../../tooling/catalog";
import { checkNox, findNox, versionNotice, versionsOf } from "./app";

const own = "tooling/catalog/catalog.json";
let root = "";
let dist = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nox-app-"));
  dist = join(root, "node_modules/@lesomnus/nox/dist");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
/** A Nox with these components, and its catalog if it has one. */
function install(names: readonly string[], catalog?: object) {
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "../package.json"), '{ "version": "0.0.9" }');
  const list = names.map((name, i) => `v${i} as ${name}`).join(", ");
  writeFileSync(join(dist, "index.js"), `export { ${list} };\n`);
  if (catalog)
    writeFileSync(join(dist, "catalog.json"), JSON.stringify(catalog));
}
const without = (...gone: string[]) =>
  componentNames.filter((name) => !gone.includes(name));
const ui = new Set(["Button", "Tabs"]);

describe("the versions of Studio and Nox", () => {
  const studio = (version: string) => ({
    name: "@lesomnus/nox-studio",
    version,
  });

  it("are told if they are not from one release", () => {
    expect(versionNotice(studio("0.1.7"), "0.1.5")).toBe(
      "Studio 0.1.7 with @lesomnus/nox 0.1.5. Take both archives from the same release.",
    );
    expect(versionNotice(studio("0.1.7-dev.4"), "0.1.7")).toBeTruthy();
  });

  it("are fine in one release, in archives without a version and in the checkout", () => {
    expect(versionNotice(studio("0.1.7"), "0.1.7")).toBeUndefined();
    expect(versionNotice(studio("0.1.0"), "0.1.0")).toBeUndefined();
    const checkout = { name: "@lesomnus/nox", version: "0.1.0" };
    expect(versionNotice(checkout, "0.1.7")).toBeUndefined();
    expect(versionNotice(studio("0.1.7"), undefined)).toBeUndefined();
    expect(versionNotice({}, "0.1.7")).toBeUndefined();
  });

  it("come from the packages", async () => {
    expect(await findNox(root)).toBeUndefined();
    install(componentNames);
    expect((await findNox(root))?.version).toBe("0.0.9");
    const own = join(root, "node_modules/@lesomnus/nox-studio");
    mkdirSync(own);
    writeFileSync(join(own, "package.json"), JSON.stringify(studio("0.1.7")));
    expect(await versionsOf(root, own)).toContain("Studio 0.1.7 with");
    expect(await versionsOf(root, ".")).toBeUndefined();
  });
});

describe("the Nox of an app", () => {
  it("needs nothing to be said if it is the same", async () => {
    install(componentNames);
    copyFileSync(own, join(dist, "catalog.json"));
    expect(await checkNox(root, ui)).toEqual({ notices: [] });
  });

  it("can lack components, which are not offered then", async () => {
    install(without("Grid", "GridItem", "Text"));
    const { notices, catalog } = await checkNox(root, ui);
    expect(notices).toEqual([
      "@lesomnus/nox 0.0.9 of this app lacks Text, Grid, GridItem. Studio does not offer them.",
    ]);
    const names = catalog!.components.map((c) => c.name);
    expect(names).toEqual(without("Grid", "GridItem", "Text"));
    for (const { component, name, template, starter } of catalog!.presets) {
      expect(["Grid", "GridItem", "Text"]).not.toContain(component ?? name);
      expect(template + starter).not.toMatch(/<(Grid|GridItem|Text)\b/);
    }
    expect(names).toContain("Dialog");
  });

  it("says itself which properties it has", async () => {
    const theirs = JSON.parse(readFileSync(own, "utf8"));
    for (const component of theirs.components)
      component.fields = component.fields.filter(
        (f: { name: string }) => f.name !== "width",
      );
    install(componentNames, theirs);
    const found = await checkNox(root, ui);
    expect(found.notices).toEqual([]);
    expect(found.catalog).toEqual(theirs);
  });

  it("can describe itself in a way that this Studio does not read", async () => {
    install(componentNames, { version: "9.0.0", components: "?" });
    const { notices, catalog } = await checkNox(root, ui);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/has version 9\.0\.0, and this Studio reads/);
    // Nobody knows which attributes its components take.
    expect(catalog!.attributes).toEqual([]);
    expect(catalog!.components.length).toBeGreaterThan(9);
  });

  it("has to have what Studio itself is made of", async () => {
    // As at da2171a, which had none of the layout primitives.
    install(without("Stack", "Text", "Box"));
    await expect(
      checkNox(root, new Set([...ui, "Stack", "Text"])),
    ).rejects.toThrow(
      /made of components that @lesomnus\/nox 0\.0\.9 .* does not have: Stack, Text\. Install the version/,
    );
    rmSync(dist, { recursive: true });
    await expect(checkNox(root, ui)).rejects.toThrow(/has no built/);
  });
});
