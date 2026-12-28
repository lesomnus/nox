import ts from "typescript";
import { expect, test } from "vitest";
import { moduleOfPage, readEntry, setupFor } from "./entry";
import { importsNox } from "./uses-nox";

const read = (code: string) => readEntry(ts, code, "src/main.tsx");

test("finds the module that a page runs", () => {
  expect(
    moduleOfPage(`<!-- <script type="module" src="/old.js"></script> -->
<script src="/early.js"></script>
<script type="module" src="https://cdn.example/x.js"></script>
<script type="module" src="/src/main.tsx?x"></script>`),
  ).toBe("/src/main.tsx");
  expect(moduleOfPage(`<script type="module">let a;</script>`)).toBe(undefined);
});

test("reads the style sheets and what is around the app", () => {
  const { styles, wrappers } = read(`import "./styles.css";
import "./polyfill";
import classes from "./main.module.css";
import { ThemeProvider as Theme } from "./theme";
import * as query from "query";
createRoot(root).render(
  <StrictMode><Theme value={classes.a}>
    <query.Provider><App /></query.Provider>
  </Theme></StrictMode>,
);`);
  expect(styles).toEqual(["./styles.css"]);
  expect(wrappers).toEqual([
    { name: "Theme", from: "./theme" },
    { name: "query.Provider", from: "query" },
  ]);
});

test("does not guess what code decides", () => {
  expect(read(`root.render(app)`).wrappers).toEqual([]);
  expect(read(`root.render(<App />)`).wrappers).toEqual([]);
  expect(
    read(`root.render(<A>{signedIn ? <App /> : <Login />}</A>)`).wrappers,
  ).toEqual([{ name: "A" }]);
});

test("writes a setup with the sheets, and lists the components", () => {
  const entry = {
    file: "src/main.tsx",
    styles: ["./styles.css", "normalize.css"],
    wrappers: [{ name: "Theme", from: "./theme" }],
  };
  const code = setupFor(entry, "studio/setup.tsx");
  expect(code).toContain('import "../src/styles.css";\nimport "normalize.css"');
  expect(code).toContain('//   <Theme> from "../src/theme"');
  expect(code).not.toMatch(/^import .*theme/m);
  expect(setupFor({ ...entry, wrappers: [] }, "studio/setup.tsx")).toContain(
    "export default defineSetup({});",
  );
});

test.each([
  [`import { Stack } from "@lesomnus/nox";`, true],
  [`import '@lesomnus/nox/styles.css'`, true],
  [`@import "@lesomnus/nox/styles.css";`, true],
  [`import { defineSetup } from "@lesomnus/nox-studio";`, false],
  [`const a = 1;`, false],
])("knows whether %s imports Nox", (code, expected) => {
  expect(importsNox(code)).toBe(expected);
});
