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
