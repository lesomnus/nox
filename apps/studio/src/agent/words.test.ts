import { expect, it } from "vitest";
import type { Permissions } from "../client";
import { beyond } from "./words";

const scope = (more: Partial<Permissions>): Permissions => ({
  targets: [],
  operations: [],
  code: [],
  imports: [],
  ...more,
});

it("tells only what a wider scope adds", () => {
  const has = scope({
    targets: [{ document: "a", components: ["Plans"] }, { document: "b" }],
    operations: ["set"],
    code: ["jsx"],
    imports: ["*"],
  });
  const wanted = scope({
    targets: [
      { document: "a", components: ["Plans", "PlanCard"] },
      { document: "b", components: ["Other"] },
      { document: "c" },
    ],
    operations: ["set", "extract"],
    code: ["jsx", "logic"],
    imports: ["react"],
  });
  expect(beyond(wanted, has)).toEqual({
    targets: [{ document: "a", components: ["PlanCard"] }, { document: "c" }],
    operations: ["extract"],
    code: ["logic"],
    imports: [],
  });
  // A whole file is more than a part of it.
  const whole = scope({ targets: [{ document: "a" }] });
  expect(beyond(whole, has).targets).toEqual(whole.targets);
});
