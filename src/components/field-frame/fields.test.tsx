import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import {
  DateField,
  DateTimeField,
  FileField,
  NumberField,
  TimeField,
} from "@lesomnus/nox";
import { accepts } from "../file-field/file-field";

const input = (output: string) => /<input[^>]*>/.exec(output)![0];
const attribute = (tag: string, name: string) =>
  new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];

it.each([
  ["number", <NumberField label="Size" hint="In all" required name="size" />],
  ["date", <DateField label="Size" hint="In all" required name="size" />],
  ["time", <TimeField label="Size" hint="In all" required name="size" />],
  [
    "datetime-local",
    <DateTimeField label="Size" hint="In all" required name="size" />,
  ],
  ["file", <FileField label="Size" hint="In all" required name="size" />],
])("gives a %s input its label, its hint and its attributes", (type, field) => {
  const output = html(field);
  const control = input(output);
  expect(attribute(control, "type")).toBe(type);
  expect(attribute(control, "name")).toBe("size");
  expect(control).toContain('required=""');
  const id = attribute(control, "id");
  expect(output).toContain(`for="${id}"`);
  const hint = attribute(control, "aria-describedby")!;
  expect(output).toMatch(new RegExp(`id="${hint}"[^>]*>In all<`));
  expect(control).not.toContain("aria-invalid");
});
it("marks what is wrong, and gives the other attributes to the field", () => {
  const output = html(
    <NumberField
      label="Size"
      error="Too large"
      hint="In all"
      data-testid="size"
      className="mine"
      value={3}
      unit="kg"
      stepper
    />,
  );
  expect(output).toMatch(/^<div data-testid="size" class="[^"]*mine"/);
  expect(input(output)).toContain('aria-invalid="true"');
  expect(input(output)).toContain('value="3"');
  // The unit is read out before the error.
  const [unit, error] = attribute(input(output), "aria-describedby")!.split(
    " ",
  );
  expect(output).toMatch(new RegExp(`id="${unit}"[^>]*>kg<`));
  expect(output).toMatch(new RegExp(`id="${error}"[^>]*>Too large<`));
  expect(output).not.toContain("In all");
});
it("asks a phone for digits only where no other key is needed", () => {
  const mode = (field: React.ReactElement) =>
    attribute(input(html(field)), "inputMode");
  expect(mode(<NumberField label="A" />)).toBeUndefined();
  expect(mode(<NumberField label="A" min={-5} />)).toBeUndefined();
  expect(mode(<NumberField label="A" min={0} />)).toBe("numeric");
  expect(mode(<NumberField label="A" min={0} step={0.5} />)).toBe("decimal");
  expect(mode(<NumberField label="A" min={0} step="any" />)).toBe("decimal");
});
it("shows the files that the app has chosen", () => {
  const files = ["a.csv", "b.csv"].map((name) => new File(["x"], name));
  const output = html(<FileField label="Sheets" multiple files={files} />);
  expect(output).toContain("a.csv");
  expect(output).toContain("b.csv");
  expect(output).toContain('aria-label="Clear Sheets"');
  const many = html(
    <FileField label="Sheets" files={[...files, ...files]} multiple />,
  );
  expect(many).toContain("4 selected");
});
it("takes a dropped file by the rule of `accept`", () => {
  const csv = new File([""], "List.CSV", { type: "text/csv" });
  const png = new File([""], "a.png", { type: "image/png" });
  expect(accepts(undefined, png)).toBe(true);
  expect(accepts(".csv, image/*", csv)).toBe(true);
  expect(accepts(".csv, image/*", png)).toBe(true);
  expect(accepts("text/csv", csv)).toBe(true);
  expect(accepts("text/csv", png)).toBe(false);
  expect(accepts(".pdf", csv)).toBe(false);
});
