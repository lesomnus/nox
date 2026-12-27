import { shoot } from "./replay";
import { expect, test } from "./studio";

const source = `import { Button, Section, SectionHeading, Stack, Text } from "@lesomnus/nox";

export default function Workspace() {
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>Billing happens monthly</Text>
      <Text>See Billing for details</Text>
      <Section>
        <SectionHeading title="Billing" />
        <Button variant="outline">Reset billing address</Button>
      </Section>
    </Stack>
  );
}
`;
test.use({ source, agent: "scripted" });

test("a layer is found by what it says, and is called that", async ({
  studio,
  page,
}) => {
  const input = page.getByRole("textbox", { name: "Request" });
  const options = page
    .getByRole("listbox", { name: "Layers and files" })
    .getByRole("option");
  const about = page.getByRole("group", { name: "About" });
  await studio.selectLayer(0);
  await page.keyboard.press("Control+j");

  // The one that says just this comes before those that say it as well.
  await input.pressSequentially("Put @Billing");
  await expect(options.first()).toHaveText(/^SectionHeading“Billing”/);
  await expect(options).toHaveCount(4);
  await shoot(page, "mentions");
  await input.press("Enter");
  await expect(input).toHaveValue("Put @Billing ");
  await expect(about).toContainText("Billing");

  // What follows a name is no name, so that Enter sends it.
  await input.pressSequentially("for");
  await expect(options).toHaveCount(0);

  await input.pressSequentially(" @reset bill");
  await expect(options).toHaveText([/^Button“Reset billing address”/]);
  await input.press("Tab");
  await expect(input).toHaveValue("Put @Billing for @Reset billing address ");
  // The kind, a property, and words in another order.
  await input.pressSequentially("and @outline button");
  await expect(options).toHaveText([/^Button/]);
  await input.press("Escape");
  await shoot(page, "mentioned");

  await input.press("Enter");
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.locator(".request small")).toHaveText([
    /Stack/,
    "Billing",
    "Reset billing address",
  ]);
});
