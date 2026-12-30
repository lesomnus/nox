import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { noProject } from "../../../tooling/catalog";
import { ClassIndex, indexOf, styleUses } from "./style-uses";

let root: string;
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "nox-uses-"))));
afterEach(() => rmSync(root, { recursive: true }));

const project = { ...noProject, aliases: [["@/", "/src/"]] } as never;
const usesOf = (path = "src/card.module.css") => styleUses(root, project, path);

it("counts the elements that name a class of a style sheet", async () => {
  const css = `import s from "./card.module.css";\n`;
  write(
    "src/a.tsx",
    `${css}<><i className={s.card} /><b className={s.card} /></>`,
  );
  write(
    "src/deep/b.tsx",
    `import * as all from "@/card.module.css";
<i className={clsx(all["card"], on && all.row, other.row, !on && all?.card)} />`,
  );
  write("src/c.tsx", `${css}<i className={s[size]} />`);
  write(
    "src/d.tsx",
    `import s from "./other.module.css";\n<i className={s.card} />`,
  );
  write(
    "src/e.js",
    `${css}// s.card and s[size]\nconst text = "s.row";\n<Tag look={{ root: s.row }} />`,
  );
  write("node_modules/x/e.tsx", `${css}<i className={s.card} />`);
  const { classes, code, dynamic } = await usesOf();
  expect(classes.card).toHaveLength(2);
  expect(classes.card).toEqual(
    expect.arrayContaining([
      { path: "src/a.tsx", count: 2 },
      // It can be on the element for two reasons and is still one.
      { path: "src/deep/b.tsx", count: 1 },
    ]),
  );
  expect(classes.row).toEqual(
    expect.arrayContaining([
      { path: "src/deep/b.tsx", count: 1 },
      { path: "src/e.js", count: 1 },
    ]),
  );
  expect(code).toEqual({});
  expect(dynamic).toEqual(["src/c.tsx"]);
});

it("does not give a number for what code does with a class", async () => {
  const css = `import s from "./card.module.css";\n`;
  write(
    "src/a.tsx",
    `${css}const look = s.card;\n<><i className={look} /><b className={look} /></>`,
  );
  write("src/b.tsx", `${css}const { row, ...rest } = s;`);
  write(
    "src/c.tsx",
    `import { row as r } from "./card.module.css";\n<i className={r} />`,
  );
  write("src/d.tsx", `export { default } from "./card.module.css";`);
  write("src/e.tsx", `${css}<i className={s.card} <`);
  const { classes, code, dynamic } = await usesOf();
  expect(classes).toEqual({ row: [{ path: "src/c.tsx", count: 1 }] });
  expect(code).toEqual({ card: ["src/a.tsx"], row: ["src/b.tsx"] });
  expect(dynamic.sort()).toEqual(["src/b.tsx", "src/d.tsx", "src/e.tsx"]);
});

it("counts the elements with a class of plain CSS in every file", async () => {
  write("src/page.css", ".promo { gap: 1px }\n.promo-lg:hover, #x .lead {}");
  write(
    "src/a.tsx",
    `<Stack direction="row"><i className="promo lead" title="promo" />promo
<b className={on ? "promo" : "none"} /></Stack>`,
  );
  write("src/deep/b.tsx", `<i className={clsx({ promo: on === "lead" })} />`);
  write("index.html", `<body class="promo"><p>lead</p></body>`);
  write("src/c.tsx", "<i className={`x promo-${size}`} />");
  // It makes other classes, such as `p-4`.
  write("src/f.ts", "const pad = (n) => `p${side}-${n}`;");
  write("src/d.ts", `if (kind === "lead") node.classList.add("promo");`);
  write("src/e.tsx", `<Card look="lead" />`);
  const { classes, code, dynamic } = await usesOf("src/page.css");
  const count = (name: string) =>
    Object.fromEntries(classes[name].map((u) => [u.path, u.count]));
  expect(count("promo")).toEqual({
    "src/a.tsx": 2,
    "src/deep/b.tsx": 1,
    "index.html": 1,
  });
  expect(count("lead")).toEqual({ "src/a.tsx": 1 });
  expect(code).toEqual({
    promo: ["src/d.ts"],
    "promo-lg": ["src/c.tsx"],
    lead: ["src/e.tsx"],
  });
  expect(dynamic).toEqual([]);
});

it("says that a file was too large to read", async () => {
  write("src/page.css", ".promo {}");
  write("src/a.ts", `"${"x".repeat(1_000_001)}"`);
  expect((await usesOf("src/page.css")).partial).toBe(true);
});

it("compiles only what can have the class, and only again after a change", async () => {
  const page = `<i className="promo" />`;
  write("src/page.css", ".promo-lg { gap: 1px }\n.promo { gap: 1px }");
  write("src/a.tsx", page);
  write("src/late.tsx", `<i className={\`promo-${"$"}{size}\`} />`);
  // They are about something else with that name.
  write("src/names.ts", "export const promo = 1;\n// promo\nuse(promo);");
  write("src/a.test.tsx", page);
  write("src/__tests__/b.tsx", page);
  write("src/size.ts", `export const size = "lg";`);
  // A class without a quote next to it.
  write("src/long.tsx", `<i className="a\n  promo\n  b" />`);
  write("src/keys.tsx", `<i className={clsx({\n  promo: on,\n})} />`);
  const count = async () =>
    Object.fromEntries(
      ((await usesOf("src/page.css")).classes.promo ?? []).map((u) => [
        u.path,
        u.count,
      ]),
    );
  const all = { "src/a.tsx": 1, "src/long.tsx": 1, "src/keys.tsx": 1 };
  expect(await count()).toEqual(all);
  const index = indexOf(root);
  expect(index.compiled).toBe(4);
  // A file that is only a moment old counts as new.
  await new Promise((resolve) => setTimeout(resolve, 80));
  await count();
  const { compiled } = index;
  expect(await count()).toEqual(all);
  expect(index.compiled).toBe(compiled);

  write("src/a.tsx", `<p>${page}${page}</p>`);
  write("src/new/c.tsx", page);
  rmSync(join(root, "src/keys.tsx"));
  expect(await count()).toEqual({
    "src/a.tsx": 2,
    "src/long.tsx": 1,
    "src/new/c.tsx": 1,
  });
});

it("reads a large app once", async () => {
  const index = new ClassIndex(resolve("."));
  const names = async () => {
    const { user, system } = process.cpuUsage();
    const { found } = await index.names("apps/studio/src/x.css", ["page"]);
    const now = process.cpuUsage();
    return { found, ms: (now.user + now.system - user - system) / 1000 };
  };
  const first = await names();
  expect(first.found.length).toBeGreaterThan(20);
  const { compiled } = index;
  const again = await names();
  expect(index.compiled - compiled).toBeLessThan(5);
  expect(again.found.length).toBe(first.found.length);
  // What it takes of a processor, which other work on the machine does not change much.
  expect(again.ms).toBeLessThan(400);
  expect(again.ms).toBeLessThan(first.ms / 3);
});
