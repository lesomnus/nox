import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./studio";

const source = `import { Stack, Text } from "@lesomnus/nox";
import { useState } from "react";
import styles from "./page.module.css";
export default function Screen() {
  const [count, setCount] = useState(0);
  return (
    <main className={styles.page}>
      <button type="button" onClick={() => setCount(count + 1)}>
        Clicked {count}
      </button>
      <Stack gap={8}>
        <Text>Stacked</Text>
      </Stack>
    </main>
  );
}
`;
const css = `.page {
  display: flex;
  gap: 12px;
}
`;
test.use({ source, files: { "page.module.css": css } });

test("what somebody did in the preview stays when files are saved in quick succession", async ({
  studio,
  page,
}) => {
  await page.keyboard.press("p");
  const button = studio.screen().getByRole("button");
  await button.click();
  await button.click();
  // Every save of the style sheet runs the screen again, next to its own.
  for (let burst = 0; burst < 6; burst++) {
    for (let i = 0; i < 6; i++) {
      writeFileSync(studio.file, source.replace("Stacked", `Row ${burst}${i}`));
      writeFileSync(
        join(studio.file, "../page.module.css"),
        css.replace("12px", `${burst * 6 + i}px`),
      );
      // How far apart the saves of the tool outside are.
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    await expect(studio.screen().getByText(`Row ${burst}5`)).toBeVisible();
    await expect(studio.screen().locator("main")).toHaveCSS(
      "gap",
      `${burst * 6 + 5}px`,
    );
    await expect(button).toHaveText("Clicked 2");
  }
});
