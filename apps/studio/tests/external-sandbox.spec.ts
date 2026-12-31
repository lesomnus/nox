import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { built, test, type App } from "./external";
import { expect } from "./studio";

// Pages with live data: from a server that runs in the page, or from a real one behind a proxy.
test.use({
  example: { name: "studio-sandbox", screen: "src/pages/assets.tsx" },
});
const start = (app: App, env?: Record<string, string>) =>
  app.start(process.env.NOX_STUDIO_SERVER ?? built("nox-studio-server"), env);
const frame = (page: Page, index = 0) =>
  page
    .locator(`.art[data-frame="${index}"] iframe`)
    .contentFrame()
    .locator("#root");

test("every frame shows the data of one server in the page, and an edit keeps it", async ({
  studio,
  app,
}) => {
  const { page } = studio;
  const isolated = () => self.crossOriginIsolated;
  expect(await page.evaluate(isolated)).toBe(true);
  expect(await studio.screen().locator("html").evaluate(isolated)).toBe(true);
  await expect(frame(page)).toContainText("Laptop");
  await expect(frame(page)).toContainText("Ada, start 1");

  await studio.button("Compare widths").first().click();
  for (const index of [0, 1, 2]) {
    await expect(frame(page, index)).toContainText("Camera");
    // Each of them would have started one of its own.
    await expect(frame(page, index)).toContainText("Ada, start 1");
  }

  await studio.writeOutside(
    studio.read().replace(/(<Text as="h1">)Assets/, "$1All assets"),
  );
  for (const index of [0, 1, 2]) {
    await expect(frame(page, index)).toContainText("All assets");
    await expect(frame(page, index)).toContainText("Ada, start 1");
  }

  // The page that ran the server is gone, and the next one goes on with its data.
  await page.reload();
  await expect(frame(page)).toContainText("Ada, start 2", { timeout: 30_000 });
  await expect(frame(page)).toContainText("Laptop");
  expect(app.diff()).toHaveLength(2);
});

test("a real server keeps the session of the person, and hears nothing while designing", async ({
  app,
  page,
}) => {
  const heard: string[] = [];
  const server = createServer((req, res) => {
    const method = req.url!.replace("/api/", "");
    const signedIn = /\bsession=ada\b/.test(req.headers.cookie ?? "");
    heard.push(method);
    if (method === "sign-in")
      res.setHeader(
        "set-cookie",
        "session=ada; Path=/; HttpOnly; SameSite=Lax",
      );
    else if (!signedIn)
      return void res.writeHead(401).end("Nobody is signed in.");
    const body =
      method === "session"
        ? { name: "Ada at the server" }
        : [{ id: "a-9", name: "Forklift", place: "Incheon" }];
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const { url, stop } = await start(app, {
    API_ADDR: `http://127.0.0.1:${port}`,
    VITE_BACKEND: "http",
  });
  try {
    await page.goto(url);
    await expect(frame(page)).toContainText("Nobody is signed in.", {
      timeout: 60_000,
    });
    const button = frame(page).getByRole("button", { name: "Sign in" });
    const at = (await button.boundingBox())!;
    const click = () =>
      page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await click();
    await page.getByRole("radio", { name: "Preview" }).check();
    expect(heard).not.toContain("sign-in");
    await button.click();
    await expect(frame(page)).toContainText("Forklift");
    await expect(frame(page)).toContainText("Ada at the server");

    await page.reload();
    await expect(frame(page)).toContainText("Forklift", { timeout: 30_000 });
    expect(heard.filter((method) => method === "sign-in")).toHaveLength(1);
  } finally {
    await stop();
    server.close();
  }
});

const address = (page: Page) =>
  page.getByRole("textbox", { name: "Address of the screen" });

test("a page of the app opens at its address, alone or with the app around it", async ({
  studio,
  app,
}) => {
  const { page } = studio;
  await expect(address(page)).toHaveValue("/assets");
  await page.keyboard.press("Control+o");
  const find = page.getByRole("dialog", { name: "Open file" });
  await expect(find.getByRole("option", { name: "/assets/:id" })).toBeVisible();
  await find.getByRole("combobox").fill("/assets/a-2");
  await page.keyboard.press("Enter");
  await expect(frame(page)).toContainText("a-2 in Busan");
  await expect(address(page)).toHaveValue("/assets/a-2");

  await address(page).fill("/assets/a-3");
  await address(page).press("Enter");
  await expect(frame(page)).toContainText("Label printer");
  await address(page).fill("assets");
  await address(page).press("Enter");
  await expect(page.getByRole("alert")).toContainText("begins with a slash");
  await address(page).press("Escape");

  const layers = await studio.layers().allTextContents();
  await expect(frame(page)).not.toContainText("Signed in as");
  await page.getByRole("switch", { name: "With the app around it" }).click();
  await expect(frame(page)).toContainText("Signed in as Ada");
  await expect(frame(page)).toContainText("Label printer");
  expect(await studio.layers().allTextContents()).toEqual(layers);

  // A button of the page changes the data in Preview only.
  await studio.click(frame(page).getByRole("button"));
  await expect(studio.selection()).toBeVisible();
  await page.getByRole("radio", { name: "Preview" }).check();
  await expect(frame(page).getByRole("heading")).toHaveText("Label printer");
  await frame(page).getByRole("button").click();
  await expect(frame(page).getByRole("heading")).toHaveText(
    "Label printer, checked",
  );

  // The page stays, and Studio offers the one that the app goes to.
  await frame(page).getByRole("link", { name: "Assets" }).click();
  await expect(frame(page).getByRole("heading")).toHaveText(
    "Label printer, checked",
  );
  await page.getByRole("button", { name: "Open assets" }).click();
  await expect(frame(page)).toContainText("Label printer, checkedSeoul");
  await page.getByRole("radio", { name: "Design" }).check();
  await expect(address(page)).toHaveValue("/assets");
  expect(app.diff()).toEqual([]);
});

test("the page and its server go on while the app goes from page to page", async ({
  studio,
  app,
}) => {
  const { page } = studio;
  const html = studio.screen().locator("html");
  const start = frame(page).getByText(/^Ada, start \d+$/);
  const go = async (to: string) => {
    await address(page).fill(to);
    await address(page).press("Enter");
  };
  const open = async (to: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill(to);
    await expect(
      find.getByRole("option", { name: to, exact: false }).first(),
    ).toBeVisible();
    await page.keyboard.press("Enter");
  };
  await expect(frame(page)).toContainText("Laptop");
  const first = await start.textContent();
  let documents = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) documents++;
  });
  // A new document would not have it.
  await html.evaluate((html) =>
    html.ownerDocument.body.setAttribute("id", "kept"),
  );

  await open("/assets/a-2");
  await expect(frame(page)).toContainText("a-2 in Busan");
  await go("/assets/a-3");
  await expect(frame(page)).toContainText("Label printer");
  await page.getByRole("switch", { name: "With the app around it" }).click();
  await expect(frame(page)).toContainText("Signed in as Ada");
  await page.getByRole("switch", { name: "With the app around it" }).click();
  await expect(frame(page)).not.toContainText("Signed in as Ada");
  await page.getByRole("radio", { name: "Preview" }).check();
  await page.getByRole("radio", { name: "Design" }).check();
  await open("/assets");
  await expect(start).toHaveText(first!);
  await expect(frame(page)).toContainText("Laptop");
  await go("/assets?as=Mina");
  await expect(frame(page)).toContainText("Mina, start");
  await expect(html.locator("body#kept")).toHaveCount(1);
  expect(documents).toBe(0);

  // An edit and its way back still find the page that is open now.
  const before = studio.read();
  await studio.writeOutside(
    before.replace(/(<Text as="h1">)Assets/, "$1All assets"),
  );
  await expect(frame(page)).toContainText("All assets");
  await studio.writeOutside(before);
  await expect(frame(page)).not.toContainText("All assets");
  await expect(html.locator("body#kept")).toHaveCount(1);
  expect(app.diff()).toEqual([]);
});

test("an edit is undone after a way to another page and back", async ({
  studio,
  app,
}) => {
  const { page } = studio;
  const open = async (to: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill(to);
    await page.keyboard.press("Enter");
  };
  const button = frame(page).getByRole("button", { name: "Mark as checked" });
  await expect(frame(page)).toContainText("Laptop");
  await open("/assets/a-2");
  await studio.click(button);
  await expect(studio.selection()).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(button).toHaveCount(0);
  await expect.poll(app.diff).not.toEqual([]);
  await open("/assets");
  await expect(frame(page)).toContainText("Laptop");
  await expect(studio.selection()).toHaveCount(0);
  await open("/assets/a-3");
  await expect(frame(page)).toContainText("Label printer");
  await expect(button).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(button).toHaveCount(1);
  await expect.poll(app.diff).toEqual([]);
  // What is selected is in the page that is open now.
  await studio.click(button);
  await expect(studio.selection()).toBeVisible();
});

test("preview states are other people and other data at an address", async ({
  studio,
  app,
}) => {
  const { page } = studio;
  await page.getByRole("button", { name: "Add a preview state…" }).click();
  const dialog = page.getByRole("dialog", { name: "Preview states" });
  const at = dialog.getByRole("textbox", { name: "Address of the state" });
  await at.fill("/assets?as=Mina");
  for (const data of ["empty", "loading", "error"]) {
    await dialog.getByRole("button", { name: "Add state" }).click();
    await at.fill(`/assets?data=${data}`);
  }
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(frame(page)).toContainText("The server does not answer.");
  await expect(address(page)).toBeDisabled();

  await page.getByRole("button", { name: /^Preview state: / }).click();
  await page.getByText("Compare states", { exact: true }).click();
  await expect(frame(page, 0)).toContainText("LaptopSeoul");
  await expect(frame(page, 0)).toContainText("Mina, start");
  await expect(frame(page, 1)).toContainText("No assets yet");
  await expect(frame(page, 2)).toContainText("Loading assets…");
  await expect(frame(page, 3)).toContainText("The server does not answer.");
  expect(app.diff()).toEqual([]);
});
