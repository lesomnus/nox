import { describe, expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { readModel } from "./html";
import { homeFor, type PlainSheet } from "./sheets";

const file = "src/screens/home.tsx";
/** Where a class of the last element goes. */
function home(
  imports: string,
  elements: string,
  sheets: Record<string, string[]>,
  only?: "plain",
) {
  const source = `${imports}\nexport default () => <main>${elements}<p>New</p></main>;`;
  const { layers } = readModel(inspect(source, file).wire, source);
  const plain = Object.entries(sheets).map(
    ([path, classes]): PlainSheet => ({ path, classes }),
  );
  return homeFor({ source, file, layers }, layers.at(-1)!.id, plain, only);
}

describe("the style sheet for a new class", () => {
  const module = `import css from "./home.module.css";`;
  const page = `import "./page.css";`;
  const used = `<i className="card" />`;

  it("is the CSS Module that the screen takes classes from", () => {
    const sheets = { "src/screens/page.css": ["card"] };
    const both = `${module}\n${page}`;
    const own = { path: "src/screens/home.module.css", module: "css" };
    expect(home(both, `${used}<b className={css.a} />`, sheets)).toEqual(own);
    // One that it only imports comes after the CSS that it uses.
    expect(home(both, used, sheets)).toEqual({ path: "src/screens/page.css" });
    expect(home(both, "", sheets)).toEqual(own);
    // A class that is there as a text means nothing in a CSS Module.
    const text = [both, `<b className={css.a} />`, sheets, "plain"] as const;
    expect(home(...text)).toEqual({ path: "src/screens/page.css" });
    expect(home(module, "", {}, "plain")).toBeUndefined();
  });
  it("is the one that the elements next to it use", () => {
    const two = `import a from "./a.module.css";\nimport b from "./b.module.css";`;
    const deep = `<div><i className={b.x} /><i className={b.y} /></div>`;
    expect(home(two, `${deep}<b className={a.x} />`, {})?.module).toBe("a");
    expect(home(two, deep, {})?.module).toBe("b");
  });
  it("is the CSS that the screen imports and has classes of", () => {
    const sheets = {
      "src/styles/kit.css": ["card"],
      "src/screens/other.css": [],
    };
    const kit = `import "../styles/kit.css";`;
    expect(home(kit, used, sheets)?.path).toBe("src/styles/kit.css");
    // Something else has loaded it.
    expect(home("", used, sheets)?.path).toBe("src/screens/other.css");
    expect(home(kit, "", sheets)?.path).toBe("src/screens/other.css");
  });
  it("is else the nearest one, and the last of those", () => {
    const sheets = {
      "src/screens/first.css": [],
      "src/screens/page.css": [],
      "src/screens/last.css": [],
      "src/app.css": [],
      "lib/late.css": [],
    };
    expect(home("", "", sheets)?.path).toBe("src/screens/last.css");
    expect(home(page, "", sheets)?.path).toBe("src/screens/page.css");
    const far = { "src/app.css": [], "lib/late.css": [] };
    expect(home("", "", far)?.path).toBe("src/app.css");
  });
  it("is one for the whole app only if there is no other", () => {
    const all = `import "./globals.css";`;
    const globals = { "src/screens/globals.css": ["card"] };
    const sheets = { ...globals, "src/app.css": [] };
    expect(home(all, used, sheets)?.path).toBe("src/app.css");
    expect(home(all, used, globals)?.path).toBe("src/screens/globals.css");
    expect(home("", "", {})).toBeUndefined();
  });
});
