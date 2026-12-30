import { expect, it } from "vitest";
import { leavesTraces } from "./traces";

it.each([
  ["a component", `export default function A() { return null }`],
  [
    "constants",
    `const rows = [{ a: 1 }].map((r) => ({ ...r, b: \`\${r.a}\` })); export const x = rows.length > 1 ? 1 : 2;`,
  ],
  [
    "React",
    `import * as React from "react"; import { memo, createContext } from "react"; import { jsx } from "react/jsx-runtime";
     const C = createContext(null); const icon = jsx("i", {});
     const B = React.forwardRef((p, ref) => { ref.current = 1; let n = 0; n++; return null; });
     B.displayName = "B"; export default memo(B);`,
  ],
  ["parts", `function A() {} export const B = Object.assign(A, { Part: A });`],
  [
    "an enum",
    `var E = ((E2) => { E2[E2["x"] = 0] = "x"; return E2; })(E || {}); export { E };`,
  ],
  ["a class", `export class A extends Error { static { this.z = 1; } }`],
  [
    "an effect that cleans up",
    `function A() { const f = () => {}; addEventListener("x", f); return () => removeEventListener("x", f) }`,
  ],
])("%s leaves nothing behind", (_, code) => {
  expect(leavesTraces(code)).toBe(false);
});

it.each([
  ["a global", `window.x = 1;`],
  ["a call", `import { init } from "./i18n"; init();`],
  ["a call in a constant", `import { create } from "s"; const s = create();`],
  ["an element", `customElements.define("x-a", class extends HTMLElement {});`],
  ["a changed prototype", `Array.prototype.last = function () {};`],
  ["an import that is waited for", `await import("./x");`],
  ["a counter", `let n = 0; export function A() { n++; return n }`],
  [
    "a list that grows",
    `const seen = []; export function A() { seen.push(1); return seen.length }`,
  ],
  ["a map", `const cache = new Map(); export const get = (k) => cache.get(k);`],
  [
    "a style of the page",
    `export function A() { document.body.style.color = "red" }`,
  ],
  ["what is no JavaScript", `const = 1`],
])("%s may stay", (_, code) => {
  expect(leavesTraces(code)).toBe(true);
});
