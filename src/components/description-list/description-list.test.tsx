import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DescriptionList } from "./description-list";

it("takes elements as labels, and names their help by the words", () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const output = html(
    <DescriptionList
      rows={[
        {
          label: (
            <>
              Serial <b>number</b>
            </>
          ),
          value: "A1",
          description: "On the back.",
        },
        { label: <i>Maker</i>, value: "B2" },
      ]}
    />,
  );
  expect(output).toContain("Serial <b>number</b>");
  expect(output).toContain('aria-label="About Serial number"');
  // Two rows without an id and a text have different keys.
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

it("has the monospace font only for the values that ask for it", () => {
  const output = html(
    <DescriptionList
      rows={[
        { label: "Name", value: "Laptop" },
        { label: "Serial", value: "SN310", mono: true },
      ]}
    />,
  );
  expect(output).toMatch(/<dd class="(?![^"]*_mono_)[^"]*">Laptop/);
  expect(output).toMatch(/<dd class="[^"]*_mono_[^"]*">SN310/);
});
