import { expect, it } from "vitest";
import { noProject } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { componentNamed, screenOf, viewOf } from "./component";
import { changesElsewhere, type FileVersions } from "./elsewhere";
import { readModel } from "./html";
import { ruleChanges, ruleWords } from "./rule-changes";
import { classesOfTag } from "./sheets";

const version = (path: string, source: string) => ({
  source,
  ...(path.endsWith("x") && {
    model: readModel(inspect(source, path).wire, source),
  }),
});
const file = (path: string, before: string, after = before): FileVersions => ({
  path,
  before: version(path, before),
  after: version(path, after),
});
/** The changes that show on the first file, with the tags of the layers that show them. */
function found(files: FileVersions[], component?: string) {
  const [main] = files;
  const model = main.after.model!;
  const view = viewOf(model, { component });
  return changesElsewhere({
    view,
    files: files.filter((f) => f.after.model),
    sheets: files.filter((f) => !f.after.model),
    project: noProject,
    open: component ? componentNamed(model, component) : screenOf(model),
    classesOf: (layer, { path, after }) =>
      classesOfTag(layer.opening, after.source, path),
  }).map((e) => ({
    ...e,
    on: e.nodes.map((id) => view.layers.find((l) => l.id === id)!.opening),
  }));
}

const plans = `import { Stack, Text } from "@lesomnus/nox";
function Price() {
  return <Text>12</Text>;
}
function PlanCard({ name }: { name: string }) {
  return <Stack gap={8}><Text>{name}</Text><Price /></Stack>;
}
export default function Plans() {
  return <Stack><PlanCard name="Free" /><Text>or</Text><PlanCard name="Team" /></Stack>;
}`;

it("points at the uses of a component that changed", () => {
  const [inside, ...others] = found([
    file("plans.tsx", plans, plans.replace("gap={8}", "gap={16}")),
  ]);
  expect(others).toEqual([]);
  expect(inside).toMatchObject({
    kind: "inside",
    name: "PlanCard",
    path: "plans.tsx",
    on: ['<PlanCard name="Free" />', '<PlanCard name="Team" />'],
    changes: [{ kind: "changed", after: { name: "Stack" } }],
  });
  // The change is of the layer that has the mark once the component is open.
  if (inside.kind !== "inside") throw inside;
  expect(inside.target).toEqual({
    node: inside.changes[0].node,
    key: `changed ${inside.changes[0].node}`,
  });
});

it("finds a change that is further inside, and what leads there", () => {
  const after = plans.replace("12<", "15<");
  const files = [file("plans.tsx", plans, after)];
  const [inside] = found(files);
  expect(inside).toMatchObject({ name: "Price", on: { length: 2 } });
  if (inside.kind !== "inside") throw inside;
  const [next] = found(files, "PlanCard");
  expect(inside.target).toEqual({ node: next.nodes[0], key: next.key });
  // It has marks of its own there.
  expect(found(files, "Price")).toEqual([]);
});

it("points at what is imported from another file of the draft", () => {
  const main = `import { Stack } from "@lesomnus/nox";
import { Row } from "./parts/row";
export default () => <Stack><Row /></Stack>;`;
  const row = `import { Text } from "@lesomnus/nox";
export function Row() { return <Text>One</Text>; }
export function Other() { return <Text>Two</Text>; }`;
  const at = (now: string) =>
    found([
      file("src/main.tsx", main),
      file("src/parts/row.tsx", row, now),
    ]).map(({ on, path }) => [on, path]);
  expect(at(row.replace("One", "Three"))).toEqual([
    [["<Row />"], "src/parts/row.tsx"],
  ]);
  expect(at(row.replace("Two", "Three"))).toEqual([]);
});

const css = `.list { display: grid; gap: 16px; }
.item { padding: 4px; }
@media (width < 600px) { .list { gap: 4px; } }`;
it("points at the elements that a rule applies to", () => {
  const main = `import styles from "./list.module.css";
function Item() { return <li className={styles.item} />; }
export default () => <ul className={styles.list}><Item /><p className={styles.lead} /></ul>;`;
  const at = (now: string) =>
    found([file("src/main.tsx", main), file("src/list.module.css", css, now)]);
  const [rule, ...others] = at(css.replace("16px", "24px"));
  expect(others).toEqual([]);
  expect(rule).toMatchObject({
    kind: "rule",
    path: "src/list.module.css",
    on: ["<ul className={styles.list}>"],
  });
  // One in a component shows on the uses of that.
  expect(at(css.replace("4px;", "8px;"))).toMatchObject([
    { kind: "inside", name: "Item", on: ["<Item />"] },
  ]);
  expect(at(`${css}\n.none { gap: 2px; }`)).toEqual([]);
});

it("says what is different in a rule", () => {
  const words = (now: string) =>
    ruleChanges(css, now, "list.module.css").map(ruleWords);
  expect(words(css.replace("16px", "24px"))).toEqual([".list gap 16px → 24px"]);
  expect(words(css.replace("gap: 4px", "gap: 2px"))).toEqual([
    ".list at @media (width < 600px) gap 4px → 2px",
  ]);
  expect(
    words(css.replace("padding: 4px;", "margin: 0; &:hover { color: red }")),
  ).toEqual([
    ".item no padding any more, new margin 0",
    ".item:hover new color red",
  ]);
  expect(words(css.replaceAll("\n", "\n\n"))).toEqual([]);
  expect(words(css + "}")).toEqual([]);
  const classes = (selector: string) =>
    ruleChanges("", `${selector} { gap: 1px }`, "a.css")[0].classes;
  expect(classes(".a .b:hover, .c > li")).toEqual(["b", "c"]);
  expect(classes(".a:not(.b)")).toEqual(["a"]);
  expect(classes("main li")).toEqual([]);
});
