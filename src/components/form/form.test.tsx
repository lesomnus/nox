import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Checkbox, ValueMenu } from "../../index";
import { FormField } from "./form";

const html = (field: React.ReactElement) => {
  const text = renderToStaticMarkup(field);
  return {
    text,
    label: /<label[^>]* for="([^"]*)"/.exec(text)?.[1],
    id: /<(?:input|textarea|select)[^>]* id="([^"]*)"/.exec(text)?.[1],
  };
};

describe("the label of a form field", () => {
  it("names a native control that is alone in it", () => {
    for (const control of [<input />, <textarea />, <select />]) {
      const { label, id } = html(<FormField label="Name">{control}</FormField>);
      expect(label).toBeTruthy();
      expect(id).toBe(label);
    }
  });
  it("uses the id that a control has", () => {
    const { label, id } = html(
      <FormField label="Name">
        <input id="name" />
      </FormField>,
    );
    expect([label, id]).toEqual(["name", "name"]);
  });
  it("leaves htmlFor and controls with a name of their own alone", () => {
    const given = html(
      <FormField label="Name" htmlFor="other">
        <input />
      </FormField>,
    );
    expect([given.label, given.id]).toEqual(["other", undefined]);
    const named = html(
      <FormField label="Name">
        <input aria-label="Name" />
      </FormField>,
    );
    expect(named.text).not.toContain("<label");
    expect(html(<FormField label="Name">text</FormField>).label).toBe(
      undefined,
    );
  });
});

it("shares a row with other fields", () => {
  const { text } = html(
    <FormField label="Name" width="fill" minWidth={80}>
      <input />
    </FormField>,
  );
  expect(text).toMatch(/class="[^"]*widthFill/);
  expect(text).toContain("--nox-min-width:80px");
  expect(text).not.toContain(' width="fill"');
});

it("labels a Checkbox and a menu that are alone in it", () => {
  expect(
    html(
      <FormField label="Terms">
        <Checkbox />
      </FormField>,
    ).label,
  ).toBeTruthy();
  const { text, label } = html(
    <FormField label="Role" error="Choose one.">
      <ValueMenu label="Role" value="a" options={[]} choose={() => {}} />
    </FormField>,
  );
  const trigger = /<button[^>]*>/.exec(text)![0];
  expect(trigger).toContain(`id="${label}"`);
  expect(trigger).toContain('aria-invalid="true"');
  expect(trigger).toMatch(/aria-describedby="[^"]+"/);
});
describe("the text below a form field", () => {
  const described = (text: string) =>
    /<input[^>]* aria-describedby="([^"]*)"/.exec(text)?.[1].split(" ");
  it("describes the control next to its own description", () => {
    const { text } = html(
      <FormField label="Name" hint="Shown to all.">
        <input aria-describedby="own" />
      </FormField>,
    );
    const [own, id] = described(text)!;
    expect(own).toBe("own");
    expect(text).toMatch(new RegExp(`id="${id}"[^>]*>Shown to all.<`));
    expect(text).not.toContain("aria-invalid");
  });
  it("shows an error instead of the hint and marks the control", () => {
    const { text } = html(
      <FormField label="Name" hint="Shown to all." error="Too short.">
        <input aria-label="Name" />
      </FormField>,
    );
    expect(text).not.toContain("Shown to all.");
    expect(text).toContain('aria-invalid="true"');
    expect(described(text)).toHaveLength(1);
  });
  it("is absent for a condition that is false, and names a group", () => {
    const none = html(
      <FormField label="Name" error={false}>
        <input />
      </FormField>,
    ).text;
    expect(none).not.toContain("aria-");
    expect(
      html(
        <FormField label="Range" hint="From and to.">
          <input />
          <input />
        </FormField>,
      ).text,
    ).toMatch(/role="group" aria-labelledby="[^"]+" aria-describedby="[^"]+"/);
  });
});
it("submits the value of a menu with a name, unless it is disabled", () => {
  const menu = (disabled: boolean) =>
    renderToStaticMarkup(
      <ValueMenu
        label="Role"
        name="role"
        disabled={disabled}
        value="admin"
        options={[]}
        choose={() => {}}
      />,
    );
  const input = (text: string) => /<input[^>]*>/.exec(text)![0];
  expect(input(menu(false))).toContain('name="role" value="admin"');
  expect(input(menu(false))).not.toContain("disabled");
  expect(input(menu(true))).toContain("disabled");
});
