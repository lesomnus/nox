import {
  componentNames,
  presets,
  type ComponentName,
} from "../../../tooling/catalog";
import { expect, test, type Studio } from "./studio";

/** The starting points of these components in one screen, each with a ref. */
const screen = (names: readonly ComponentName[]) => {
  const elements = names.map((name) => {
    const code = presets[name](name).replace("open={false}", "open={true}");
    return `      ${code.replace(`<${name}`, `<${name} ref={seen("${name}")}`)}`;
  });
  return `import {${names.join(", ")}} from "@lesomnus/nox";
const seen = (name: string) => (element: Element | null) => {
  if (element) (globalThis.seenRefs ??= {})[name] = element;
};
export default function Screen() {
  return <div>
${elements.join("\n")}
  </div>;
}
`;
};
const portals: ComponentName[] = ["Dialog", "Drawer"];
const inline = componentNames.filter((name) => !portals.includes(name));

/** Names without an element that carries their mark, and names whose ref is another element. */
const problems = (_: Element, names: readonly ComponentName[]) => {
  const { seenRefs = {} } = globalThis as unknown as {
    seenRefs?: Record<string, Element>;
  };
  return names.flatMap((name, index) => {
    const node = document.querySelector(`[data-nox-node="n${index}"]`);
    if (!node) return [`${name} drops data-nox-node`];
    return seenRefs[name] === node ? [] : [`${name} has its ref elsewhere`];
  });
};
const problemsIn = (studio: Studio, names: readonly ComponentName[]) =>
  studio.screen().locator("body").evaluate(problems, names);

test.describe("every component", () => {
  test.use({
    source: screen(inline),
    // The parts of a table are here without one.
    logs: [/In HTML, .* cannot be a child of/, /cannot contain a nested/],
  });
  test("can be found on the canvas and passes its ref", async ({ studio }) => {
    // The elements of HTML around and inside of them are layers as well.
    await expect(studio.layers().filter({ hasText: /^div/ })).not.toHaveCount(
      0,
    );
    expect(await problemsIn(studio, inline)).toEqual([]);
    for (const name of ["Switch", "SegmentedControl", "ValueMenu"] as const) {
      await studio.layers().filter({ hasText: name }).first().click();
      await expect(studio.selection()).toBeVisible();
    }
  });
});

for (const name of portals)
  test.describe(name, () => {
    test.use({ source: screen([name]) });
    test("passes its mark and its ref to what it opens", async ({ studio }) => {
      await expect.poll(() => problemsIn(studio, [name])).toEqual([]);
    });
  });
