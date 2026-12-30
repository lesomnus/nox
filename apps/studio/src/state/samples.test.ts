import { expect, it } from "vitest";
import type { Layer } from "../../../../tooling/catalog";
import { inspect } from "../source/tsx";
import { sampleProps } from "./samples";
import { readModel } from "./html";

const layerOf = (source: string): Layer =>
  readModel(inspect(source).wire, source).layers.find((l) => l.local)!;

it("takes what the file says and makes up the rest that is needed", () => {
  const layer =
    layerOf(`type Props = { title: string; userName: string; count: number; wide?: boolean;
  tone: "calm" | "loud"; icon: ReactElement; hint?: string; open: boolean };
const Card = (p: Props) => <p>{p.title}</p>;
export default ({ count }) => <Card title="First" count={count} wide />;`);
  expect(sampleProps(layer)).toEqual({
    title: "First",
    userName: "User Name",
    count: 1,
    wide: true,
    tone: "calm",
    icon: { $nox: "slot", name: "icon" },
    open: false,
  });
});
it("has something for children", () => {
  const card = `const Card = ({ children }: { children: ReactNode }) => <p>{children}</p>;`;
  const childrenOf = (inside: string) =>
    sampleProps(
      layerOf(`${card}\nexport default () => <Card>${inside}</Card>;`),
    ).children;
  expect(childrenOf("Hello")).toBe("Hello");
  expect(childrenOf("<b>x</b>")).toEqual({ $nox: "slot", name: "children" });
});
