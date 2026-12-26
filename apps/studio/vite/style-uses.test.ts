import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { noProject } from "../../../tooling/catalog";
import { styleUses } from "./style-uses";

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
