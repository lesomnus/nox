import { shoot } from "./replay";
import { expect, test } from "./studio";

const names = ["Billing", "Members", "Mentions"];
const source = `import { Section, SectionHeading, Stack } from "@lesomnus/nox";

export default function Workspace() {
  return (
    <Stack gap={16} padding={24} width={400}>
${names
  .map(
    (name) => `      <Section>
        <SectionHeading title="${name}" />
      </Section>
`,
  )
  .join("")}    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

test("steps that are alike are one line, which selects all that they made", async ({
  studio,
  page,
}) => {
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");
  const input = page.getByRole("textbox", { name: "Request" });
  await input.fill("Explain every section");
  await input.press("Enter");
  const log = page.getByRole("log", { name: "Conversation" });
  const steps = log.getByRole("button", {
    name: "Added 3 texts after the section headings",
  });
  await expect(steps).toBeVisible();
  await expect(log.locator(".tool-detail")).toContainText(
    "Changed Stack below 600: column, gap 8",
  );
  await expect(log).not.toContainText("[object");
  await expect(
    page.getByRole("region", { name: "Ready for you to review" }),
  ).toBeVisible();
  // One import and no longer one line for each.
  const draft = page.getByRole("region", { name: "Changes in this draft" });
  await expect(draft).toContainText("Imported Text from @lesomnus/nox");
  await steps.click();
  await expect(
    page.getByRole("treeitem", { name: /^Text/, selected: true }),
  ).toHaveCount(3);
  await shoot(page, "steps");
});
