import { expect, test, type Page } from "@playwright/test";

const open = (page: Page, story: string, width = 480) =>
  page.goto(
    `/iframe.html?id=components-${story}&viewMode=story&args=width:${width}`,
  );
const heights = (page: Page, labels: string[]) =>
  page
    .locator("[data-nox-form-control]")
    .evaluateAll(
      (all, labels) =>
        all
          .filter((node) =>
            labels.includes(
              node.parentElement!.querySelector("label")!.textContent!.trim(),
            ),
          )
          .map(
            (node) => node.firstElementChild!.getBoundingClientRect().height,
          ),
      labels,
    );

test("a number has steps, limits and its value as text", async ({ page }) => {
  await open(page, "numberfield--default");
  const quantity = page.getByRole("spinbutton", { name: "Quantity" });
  await expect(quantity).toHaveAccessibleDescription("The app has “3”.");
  const [less, more] = [0, 1].map((n) =>
    quantity.locator("..").locator("button").nth(n),
  );
  for (let i = 0; i < 4; i++) await more.click();
  await expect(quantity).toHaveValue("5");
  await expect(page.getByText("The app has “5”.")).toBeVisible();
  await less.click();
  await expect(page.getByText("The app has “4”.")).toBeVisible();
  await quantity.fill("");
  await expect(page.getByText("The app has “”.")).toBeVisible();
  // The buttons are not on the way of the Tab key.
  await quantity.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Name" })).toBeFocused();

  const weight = page.getByRole("spinbutton", { name: "Weight" });
  await expect(weight).toHaveAccessibleDescription("kg");
  await page.getByText("kg").click({ force: true });
  await expect(weight).toBeFocused();
  // Scrolling the page does not change the number.
  await weight.hover();
  await page.mouse.wheel(0, 100);
  await expect(weight).not.toBeFocused();
  await expect(weight).toHaveValue("1.4");
  const [name, number] = await heights(page, ["Name", "Weight"]);
  expect(number).toBeCloseTo(name, 0);
});

test("dates are text, as high as the other fields", async ({ page }) => {
  await open(page, "datefield--default");
  const start = page.getByLabel("Start");
  await start.fill("2026-04-01T08:15");
  await expect(page.getByText("The app has “2026-04-01T08:15”.")).toBeVisible();
  await expect(page.getByLabel("End", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  const all = await heights(page, ["Name", "Day", "From", "Until"]);
  expect(all).toHaveLength(4);
  for (const height of all) expect(height).toBeCloseTo(all[0], 0);
});

test("files can be chosen, taken back, reset and dropped", async ({ page }) => {
  await open(page, "filefield--default");
  const sheet = page.getByLabel("Sheet", { exact: true });
  const chosen = page.locator("output");
  const csv = (name: string) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from("a"),
  });
  await expect(page.getByText("No file chosen")).toBeVisible();
  const [name, file] = await heights(page, ["Name", "Sheet"]);
  expect(file).toBeCloseTo(name, 0);
  // All of the field opens the dialog.
  const waiting = page.waitForEvent("filechooser");
  await page.getByText("No file chosen").click({ force: true });
  await (await waiting).setFiles(csv("one.csv"));
  await expect(chosen).toHaveText("Chosen: one.csv");
  await page.getByRole("button", { name: "Clear Sheet" }).click();
  await expect(chosen).toHaveText("Chosen: –");
  await expect(sheet).toBeFocused();
  expect(await sheet.evaluate((n: HTMLInputElement) => n.validity.valid)).toBe(
    false,
  );
  await sheet.setInputFiles(csv("two.csv"));
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(chosen).toHaveText("Chosen: –");
  await expect(page.getByText("No file chosen")).toBeVisible();

  const drop = (name: string, type: string) =>
    sheet.evaluate(
      (node, [name, type]) => {
        const data = new DataTransfer();
        data.items.add(new File(["a"], name, { type }));
        node.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: data,
          }),
        );
      },
      [name, type],
    );
  await drop("photo.png", "image/png");
  await expect(page.getByRole("alert")).toHaveText(
    "This kind of file is not accepted.",
  );
  await expect(chosen).toHaveText("Chosen: –");
  await drop("three.csv", "text/csv");
  await expect(chosen).toHaveText("Chosen: three.csv");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await sheet.evaluate((n: HTMLInputElement) => n.files![0].name)).toBe(
    "three.csv",
  );
});

test("the names of files that the app keeps end inside of the field", async ({
  page,
}) => {
  await open(page, "filefield--parts", 300);
  const sheets = page.getByLabel("Sheets", { exact: true });
  expect(await sheets.evaluate((n: HTMLInputElement) => n.files!.length)).toBe(
    2,
  );
  const frame = (await sheets.locator("..").boundingBox())!;
  const name = (await page.getByText("a-long-name").boundingBox())!;
  expect(name.x + name.width).toBeLessThan(frame.x + frame.width);
  await page.getByRole("button", { name: "Clear Sheets" }).click();
  expect(await sheets.evaluate((n: HTMLInputElement) => n.files!.length)).toBe(
    0,
  );
});

test("a search says why it has not started", async ({ page }) => {
  await page.goto(
    "/iframe.html?id=components-searchchoice--remote-with-hint&viewMode=story",
  );
  const field = page.getByRole("combobox", { name: "Member" });
  await expect(field).toHaveAccessibleDescription(
    "Who gets the messages about it",
  );
  await field.click();
  await page.keyboard.type("m");
  await expect(page.getByText("Type at least 2 letters.")).toBeVisible();
  await page.keyboard.type("xy");
  await expect(page.getByText("No matches")).toBeVisible();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("mina");
  await expect(page.getByRole("option", { name: /Mina Park/ })).toBeVisible();
});
