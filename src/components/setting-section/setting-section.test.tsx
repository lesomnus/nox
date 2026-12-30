import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { SettingSection } from "./setting-section";

it("is a group that its title names and its description describes", () => {
  const output = html(
    <SettingSection
      title="Contact"
      description="How we reach you."
      className="host"
      data-x="1"
    >
      <input />
    </SettingSection>,
  );
  const [, title, description] =
    /^<div role="group" aria-labelledby="([^"]+)" aria-describedby="([^"]+)" data-x="1" class="[^"]* host"/.exec(
      output,
    )!;
  expect(output).toMatch(new RegExp(`<h2 id="${title}"[^>]*>Contact</h2>`));
  expect(output).toMatch(
    new RegExp(`<div id="${description}"[^>]*>How we reach you.</div>`),
  );
});
it("takes another name and another level, and needs no description", () => {
  const output = html(
    <SettingSection title="Contact" titleAs="h3" aria-label="Your contact" />,
  );
  expect(output).toMatch(/^<div role="group" aria-label="Your contact"/);
  expect(output).not.toContain("aria-labelledby");
  expect(output).not.toContain("aria-describedby");
  expect(output).toContain("</h3>");
});
