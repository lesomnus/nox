import { readFileSync } from "node:fs";
import { expect, test } from "./studio";

/** 501 layers: 50 rows of 9 texts. */
const rows = Array.from(
  { length: 50 },
  (_, row) => `      <Stack direction="row" gap={4} padding={2}>
${Array.from({ length: 9 }, (_, i) => `        <Text>Cell ${row}.${i}</Text>`).join("\n")}
      </Stack>`,
);
const source = `import { Stack, Text } from "@lesomnus/nox";

export default function Large() {
  return (
    <Stack width={900} gap={8}>
${rows.join("\n")}
    </Stack>
  );
}
`;
test.use({ source });
test.describe.configure({ timeout: 180_000 });

/**
 * Generous, because other work can run on the same machine. Studio needs a fraction of it, and
 * needed more than that before rows and models were kept between edits.
 */
const LIMIT = { disk: 2000, settled: 4000, select: 1000 };

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

test("an edit of a screen with 501 layers is fast", async ({
  studio,
  page,
}, info) => {
  const sent: string[] = [];
  let bytes = 0;
  page.on("response", async (response) => {
    if (!response.url().endsWith("/v1/rpc")) return;
    sent.push(response.request().postDataJSON().op);
    bytes += (await response.body().catch(() => "")).length;
  });
  const times = {
    disk: [] as number[],
    settled: [] as number[],
    select: [] as number[],
  };
  const idle = () =>
    expect(page.locator(".save-state:not([data-behind])")).toContainText(
      "Saved to",
      {
        timeout: 20_000,
      },
    );
  const gap = studio.field("gap");
  let edits = 0;
  // The first edit also loads code, so it does not count.
  for (const value of [9, 10, 11, 12, 13, 14]) {
    for (const row of [2, 0]) {
      const started = performance.now();
      await studio.layers().nth(row).click();
      await expect(studio.layers().nth(row)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      if (value > 9) times.select.push(performance.now() - started);
    }
    await gap.fill(String(value));
    await page.waitForTimeout(500);
    if (value === 9) await page.waitForTimeout(500);
    sent.length = value === 9 ? 0 : sent.length;
    const before = readFileSync(studio.file, "utf8");
    const started = performance.now();
    await page.keyboard.press("Enter");
    while (studio.read() === before) {
      expect(performance.now() - started).toBeLessThan(20_000);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const disk = performance.now() - started;
    // The app runs the new version, and everybody else can edit.
    await idle();
    await expect(studio.node(0)).toHaveCSS("gap", `${value}px`);
    if (value === 9) {
      sent.length = bytes = 0;
      continue;
    }
    edits++;
    times.disk.push(disk);
    times.settled.push(performance.now() - started);
  }
  const result = {
    disk: Math.round(median(times.disk)),
    settled: Math.round(median(times.settled)),
    select: Math.round(median(times.select)),
    requests: sent.length / edits,
    kilobytes: Math.round(bytes / edits / 1024),
  };
  const text = JSON.stringify(result);
  info.annotations.push({ type: "501 layers, median ms", description: text });
  console.log(`501 layers: ${text} ${sent.slice(0, 12).join(" ")}`);
  expect(result.disk).toBeLessThan(LIMIT.disk);
  expect(result.settled).toBeLessThan(LIMIT.settled);
  expect(result.select).toBeLessThan(LIMIT.select);
});
