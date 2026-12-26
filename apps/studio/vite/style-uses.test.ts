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

it("counts the places that name a class of a style sheet", async () => {
  const css = `import s from "./card.module.css";\n`;
  write("src/a.tsx", `${css}<i className={s.card} /><b className={s.card} />`);
  write(
    "src/deep/b.tsx",
    `import * as all from "@/card.module.css";\nclsx(all["card"], on && all.row, other.row)`,
  );
  write("src/c.tsx", `${css}<i className={s[size]} />`);
  write("src/d.tsx", `import s from "./other.module.css";\ns.card`);
  write("node_modules/x/e.tsx", `${css}s.card`);
  const project = { ...noProject, aliases: [["@/", "/src/"]] } as never;
  const { classes, dynamic } = await styleUses(
    root,
    project,
    "src/card.module.css",
  );
  expect(classes.card).toHaveLength(2);
  expect(classes.card).toEqual(
    expect.arrayContaining([
      { path: "src/a.tsx", count: 2 },
      { path: "src/deep/b.tsx", count: 1 },
    ]),
  );
  expect(classes.row).toEqual([{ path: "src/deep/b.tsx", count: 1 }]);
  expect(dynamic).toEqual(["src/c.tsx"]);
});
