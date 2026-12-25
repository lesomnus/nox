import { expect, it } from "vitest";
import { importsOf } from "./links";

it("finds the line that imports a name", () => {
  const source = `import React, { useState } from "react";
import {
  Stack,
  Buton as Action,
} from "@lesomnus/nox";
import Row from './row';
export { helper } from "./helper";
`;
  expect(importsOf(source, "Buton")).toEqual([
    { line: 4, column: 3, from: "@lesomnus/nox" },
  ]);
  expect(importsOf(source, "useState")).toMatchObject([
    { line: 1, from: "react" },
  ]);
  expect(importsOf(source, "helper")).toMatchObject([
    { line: 7, from: "./helper" },
  ]);
  expect(importsOf(source, "default")).toMatchObject([
    { line: 1, from: "react" },
    { line: 6, from: "./row" },
  ]);
  // Part of another name, and the name it gets here.
  expect(importsOf(source, "Stac")).toEqual([]);
});
