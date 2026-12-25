import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
