import { expect, it } from "vitest";
import { inspect } from "../source/tsx";
import { winnerAt } from "./parts";

it("finds the rule that decides about a property at a width", () => {
  const source = `import { Stack } from "@lesomnus/nox";
export default () => <Stack gap={40} below={[{ width: 480, gap: 4 }, { width: 600, gap: "sm", align: "center" }]} />;`;
  const [layer] = inspect(source, "a.tsx").model.layers;
  expect(winnerAt(layer, "gap", 600)).toBeUndefined();
  expect(winnerAt(layer, "gap", 599)).toEqual({ width: 600, value: "sm" });
  expect(winnerAt(layer, "gap", 300)).toEqual({ width: 480, value: 4 });
  expect(winnerAt(layer, "align", 300)).toEqual({
    width: 600,
    value: "center",
  });
  expect(winnerAt(layer, "justify", 300)).toBeUndefined();
});
