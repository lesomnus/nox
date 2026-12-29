import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckboxField, SwitchField } from "./control-field";

const nothing = () => {};
/** The tag of the control, the name and the description that it refers to. */
function read(element: ReactElement) {
  const html = renderToStaticMarkup(element);
  const control = /<(?:button|input)[^>]*>/.exec(html)![0];
  const text = (attribute: string) => {
    const id = new RegExp(`${attribute}="([^"]+)"`).exec(control)?.[1];
    return id && new RegExp(`id="${id}"[^>]*>([^<]*)`).exec(html)?.[1];
  };
  return {
    html,
    control,
    name: text("aria-labelledby"),
    description: text("aria-describedby"),
  };
}

describe.each([
  [
    "SwitchField",
    (props: object) => (
      <SwitchField label="News" checked onChange={nothing} {...props} />
    ),
  ],
  [
    "CheckboxField",
    (props: object) => <CheckboxField label="News" {...props} />,
  ],
])("%s", (_, field) => {
  it("connects the label and the description", () => {
    const { name, description, html } = read(field({ description: "Weekly" }));
    expect([name, description]).toEqual(["News", "Weekly"]);
    // The label is around the control, so the whole row reaches it.
    expect(html).toMatch(/^<label[\s\S]*<\/label>$/);
    expect(read(field({})).description).toBeUndefined();
  });
  it("puts attributes on the row and disables the control", () => {
    const { html, control } = read(
      field({
        className: "host",
        id: "row",
        style: { margin: 1 },
        disabled: true,
      }),
    );
    expect(html).toMatch(
      /^<label id="row" style="margin:1px" class="[^"]* host"/,
    );
    expect(html).toMatch(/^<label[^>]* data-disabled="true"/);
    expect(control).toContain('disabled=""');
    expect(control).not.toContain('id="row"');
  });
});
it("keeps the state of a switch", () => {
  const { control } = read(
    <SwitchField label="News" checked pending onChange={nothing} />,
  );
  expect(control).toContain('role="switch"');
  expect(control).toContain('aria-checked="true"');
  expect(control).toContain('aria-busy="true"');
});
it("gives a checkbox what a form sends", () => {
  const { control, html } = read(
    <CheckboxField
      label={
        <>
          I accept <a href="#terms">the terms</a>
        </>
      }
      name="terms"
      value="yes"
      required
      defaultChecked
    />,
  );
  for (const attribute of [
    'name="terms"',
    'value="yes"',
    'required=""',
    'checked=""',
  ])
    expect(control).toContain(attribute);
  expect(html).toContain('<a href="#terms">the terms</a>');
});
