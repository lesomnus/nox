import { expect, test, type Page } from "@playwright/test";

async function open(
  page: Page,
  name = "default",
  reducedMotion: "reduce" | "no-preference" = "reduce",
) {
  await page.emulateMedia({ reducedMotion });
  await page.goto(`/iframe.html?id=components-drawer--${name}&viewMode=story`);
  const launch = page.getByRole("button", { name: "Open drawer", exact: true });
  await launch.click();
  const drawer = page.getByRole("dialog", {
    name: "Task details",
    exact: true,
  });
  await expect(drawer).toBeVisible();
  return { drawer, launch, frame: drawer.locator('[data-drawer="frame"]') };
}

test("a page sheet fills the bottom and keeps the receding page visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(
    "/iframe.html?id=components-drawer--page-sheet&viewMode=story",
  );
  const launch = page.getByRole("button", { name: "Open page sheet" });
  await launch.click();
  const sheet = page.getByRole("dialog", { name: "Task activity" });
  const card = sheet.locator("[data-drawer-card]");
  await expect(sheet).toHaveAttribute("data-side", "bottom");
  await expect(sheet).toHaveAttribute("data-modal", "true");
  expect(await sheet.boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 390,
    height: 844,
  });
  expect(await card.boundingBox()).toEqual({
    x: 2,
    y: 40,
    width: 386,
    height: 804,
  });
  await expect(card).toHaveCSS("border-top-width", "0px");
  await expect(card).toHaveCSS("border-bottom-left-radius", "0px");
  await expect(card).toHaveCSS("border-top-left-radius", "16px");
  await expect(page.locator("body")).toHaveCSS("scale", "0.96");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("scale", "none");
  await expect(launch).toBeFocused();
});

test("a page sheet keeps the current scroll position and slides as one surface", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(
    "/iframe.html?id=components-drawer--scrolled-page-sheet&viewMode=story",
  );
  const launch = page.getByRole("button", { name: "Open page sheet" });
  await expect(launch).toBeVisible();
  const scroll = await launch.evaluate((node) => {
    document.documentElement.style.setProperty(
      "--ui-page-sheet-duration",
      "750ms",
    );
    window.scrollTo(
      0,
      scrollY + node.getBoundingClientRect().top - innerHeight / 2,
    );
    return scrollY;
  });
  expect(scroll).toBeGreaterThan(0);
  const before = (await launch.boundingBox())!;
  await launch.click();
  const sheet = page.getByRole("dialog", { name: "Task activity" });
  const frame = page.locator(
    '[data-drawer-presentation="page-sheet"] [data-drawer="frame"]',
  );
  await expect
    .poll(async () =>
      frame.evaluate((node) =>
        node
          .getAnimations()
          .some(
            (animation) =>
              animation instanceof CSSTransition &&
              animation.transitionProperty === "translate",
          ),
      ),
    )
    .toBe(true);
  await expect.poll(async () => (await frame.boundingBox())?.y).toBe(40);
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  expect((await launch.boundingBox())?.y).toBeCloseTo(before.y * 0.96 + 6, 0);
  await page.keyboard.press("Escape");
  await expect(frame).toHaveAttribute("data-closing", "true");
  await expect
    .poll(async () => (await frame.boundingBox())?.y ?? 844)
    .toBeGreaterThan(40);
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
});

for (const [name, side, width, height] of [
  ["default", "right", 420, undefined],
  ["left", "left", 340, 300],
  ["top", "top", 520, 260],
  ["bottom", "bottom", 520, 260],
] as const) {
  test(`${side} uses the selected wall and independent dimensions`, async ({
    page,
  }) => {
    const { drawer, frame, launch } = await open(page, name);
    await expect(drawer).toHaveAttribute("data-side", side);
    const openerFont = await launch.evaluate(
      (node) => getComputedStyle(node).fontFamily,
    );
    await expect(drawer).toHaveCSS("font-family", openerFont);
    const bounds = (await frame.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(await drawer.boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
    expect(bounds.width).toBeCloseTo(width, 1);
    expect(bounds.height).toBeCloseTo(height ?? viewport.height - 16, 1);
    if (side === "right")
      expect(bounds.x + bounds.width).toBeCloseTo(viewport.width - 8, 1);
    if (side === "left") expect(bounds.x).toBeCloseTo(8, 1);
    if (side === "top") expect(bounds.y).toBeCloseTo(8, 1);
    if (side === "bottom")
      expect(bounds.y + bounds.height).toBeCloseTo(viewport.height - 8, 1);
    const radius = await drawer
      .locator(".floating-card")
      .evaluate((node) => getComputedStyle(node).borderTopLeftRadius);
    expect(parseFloat(radius)).toBeGreaterThan(0);
  });
}

test("custom dimensions, end alignment and mobile clamping do not force full size", async ({
  page,
}) => {
  const { frame } = await open(page, "custom-size");
  let bounds = (await frame.boundingBox())!;
  let viewport = page.viewportSize()!;
  expect(bounds.width).toBe(320);
  expect(bounds.height).toBe(280);
  expect(bounds.x + bounds.width).toBe(viewport.width - 12);
  expect(bounds.y + bounds.height).toBe(viewport.height - 12);
  await page.setViewportSize({ width: 300, height: 240 });
  viewport = page.viewportSize()!;
  await expect
    .poll(async () => (await frame.boundingBox())!.width)
    .toBe(viewport.width - 24);
  bounds = (await frame.boundingBox())!;
  expect(bounds.height).toBe(viewport.height - 24);
});

test("contained overlay tracks the container's size and position", async ({
  page,
}) => {
  const { drawer, frame } = await open(page, "contained");
  const container = page.locator('[data-drawer-example="container"]');
  const original = (await container.boundingBox())!;
  expect(await drawer.boundingBox()).toEqual(original);
  await container.evaluate((node) => {
    node.style.width = "500px";
    node.style.height = "300px";
    node.style.marginLeft = "20px";
  });
  await expect.poll(async () => (await drawer.boundingBox())!.width).toBe(500);
  const resized = (await container.boundingBox())!;
  expect(await drawer.boundingBox()).toEqual(resized);
  const card = (await frame.boundingBox())!;
  expect(card.x + card.width).toBeCloseTo(resized.x + resized.width - 8, 1);
  expect(card.height).toBeCloseTo(resized.height - 16, 1);
});

test("focus stays inside, content clicks keep it open, and closing restores the opener", async ({
  page,
}) => {
  const { drawer, launch } = await open(page);
  const input = drawer.getByRole("textbox", { name: "Task name" });
  const close = drawer.getByRole("button", {
    name: "Close drawer",
    exact: true,
  });
  const done = drawer.getByRole("button", { name: "Done", exact: true });
  await expect(input).toBeFocused();
  await input.press("Shift+Tab");
  await expect(close).toBeFocused();
  await close.press("Shift+Tab");
  await expect(done).toBeFocused();
  await done.press("Tab");
  await expect(close).toBeFocused();
  await drawer
    .getByText("The host owns task content and actions.", { exact: false })
    .click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect(page.getByLabel("Completed closes")).toHaveText("1");
  await launch.click();
  await page.mouse.click(1, 1);
  await expect(drawer).toHaveCount(0);
  await expect(page.getByLabel("Completed closes")).toHaveText("2");
});

test("protected dismissal still permits caller-defined close actions", async ({
  page,
}) => {
  const { drawer } = await open(page, "protected");
  await page.keyboard.press("Escape");
  await page.mouse.click(1, 1);
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Done", exact: true }).click();
  await expect(drawer).toHaveCount(0);
});

test("long content scrolls in Nox ScrollArea without moving the card heading or footer", async ({
  page,
}) => {
  const { drawer } = await open(page, "long-content");
  const header = drawer.locator(".card-heading");
  const footer = drawer.locator(".card-footer");
  const before = [await header.boundingBox(), await footer.boundingBox()];
  const viewport = drawer.locator('[data-scroll-area="viewport"]');
  expect(
    await viewport.evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await viewport.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  expect([await header.boundingBox(), await footer.boundingBox()]).toEqual(
    before,
  );
  await expect(
    drawer.getByRole("button", { name: "Done", exact: true }),
  ).toBeVisible();
});

test("Card keeps its frame fixed and blurs the page through entry and exit", async ({
  page,
}) => {
  await page.goto("/iframe.html?id=components-drawer--default&viewMode=story");
  await page.addStyleTag({
    content: `
      :root { --ui-menu-reveal-duration: 10s; --ui-dialog-exit-duration: 10s; }
      body::before {
        content: "";
        position: fixed;
        inset: 0;
        z-index: 1000;
        pointer-events: none;
        background: repeating-linear-gradient(90deg, white 0 6px, black 6px 12px);
      }
    `,
  });
  await page.getByRole("button", { name: "Open drawer", exact: true }).click();
  const overlay = page.locator('[data-drawer="root"]');
  const frame = overlay.locator('[data-drawer="frame"]');
  const heading = overlay.locator(".card-heading");
  const arrived = await frame.boundingBox();
  const travel = await frame.evaluate((node) => {
    const content = node.querySelector('[data-enter-effect="reveal"]')!;
    const [reveal] = content.getAnimations();
    reveal.pause();
    reveal.currentTime = 0;
    const start = content.getBoundingClientRect().x;
    reveal.currentTime = Number(reveal.effect!.getTiming().duration);
    return start - content.getBoundingClientRect().x;
  });
  expect(travel).toBe(24);
  expect(await frame.boundingBox()).toEqual(arrived);

  async function expectBlur(phase: number) {
    await overlay.evaluate((node, phase) => {
      for (const animation of node.getAnimations({ subtree: true })) {
        const duration = Number(animation.effect?.getTiming().duration);
        if (!Number.isFinite(duration)) continue;
        animation.pause();
        animation.currentTime = duration * phase;
      }
    }, phase);
    const bounds = (await heading.boundingBox())!;
    const clip = {
      x: Math.ceil(bounds.x + 24),
      y: Math.ceil(bounds.y + 4),
      width: 120,
      height: 6,
    };
    const glass = await page.screenshot({ clip });
    const override = await page.addStyleTag({
      content:
        '[data-drawer="frame"] .floating-card::before { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }',
    });
    const sharp = await page.screenshot({ clip });
    await override.evaluate((node) => node.parentNode?.removeChild(node));
    expect(glass.equals(sharp)).toBe(false);
  }

  await expectBlur(0.25);
  await expectBlur(1);
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveAttribute("data-closing", "true");
  await expectBlur(0.5);
  expect(await frame.boundingBox()).toEqual(arrived);
  const exit = await frame.evaluate((node) => {
    const content = node.querySelector('[data-enter-effect="reveal"]')!;
    const translate = content
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSTransition &&
          animation.transitionProperty === "translate",
      )!;
    translate.currentTime = Number(translate.effect!.getTiming().duration);
    return getComputedStyle(content).translate;
  });
  expect(exit).toBe("4px");
});

test("contained nonmodal panels overlap their animations and keep an external toolbar interactive", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=components-drawer--panel-switching&viewMode=story",
  );
  await page.addStyleTag({
    content: ":root { --ui-dialog-exit-duration: 2s; }",
  });
  await page.getByRole("button", { name: "Open details", exact: true }).click();
  const overlay = page.getByRole("dialog", {
    name: "Workspace panel",
    exact: true,
  });
  const background = page.locator('[data-drawer-example="container"]');
  const backdrop = await overlay
    .locator('[data-drawer="backdrop"]')
    .elementHandle();
  await expect(background).toHaveAttribute("inert", "");
  expect((await overlay.boundingBox())!).toEqual(
    await background.boundingBox(),
  );
  const details = overlay
    .locator('[data-drawer="frame"]')
    .filter({ hasText: "Workspace details" });
  await expect(details.locator(".card-heading")).toHaveCSS("height", "24px");
  await expect(details.locator(".card-close")).toHaveCSS("width", "40px");
  await expect(details.locator(".card-body")).toHaveCSS("margin-bottom", "2px");
  await page
    .getByRole("button", { name: "Open activity", exact: true })
    .click();
  const activity = overlay
    .locator('[data-drawer="frame"]')
    .filter({ hasText: "Recent workspace activity" });
  await expect(activity).toBeFocused();
  await expect(details).toHaveAttribute("inert", "");
  await expect(details).toHaveAttribute("aria-hidden", "true");
  expect(
    await backdrop!.evaluate(
      (node) => node === document.querySelector('[data-drawer="backdrop"]'),
    ),
  ).toBe(true);
  expect((await activity.boundingBox())!.width).toBe(360);
  expect(
    await details.evaluate((node) =>
      node
        .querySelector("[data-drawer-card] > [data-drawer-motion]")!
        .getAnimations()
        .some(
          (animation) =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "opacity",
        ),
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Open details", exact: true }).click();
  await expect(details).toBeFocused();
  await expect(details).not.toHaveAttribute("inert");
  await expect(activity).toHaveCount(0);
  await details.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(background).not.toHaveAttribute("inert");
  await expect(
    page.getByRole("button", { name: "Open details", exact: true }),
  ).toBeFocused();
});

test("exit completes once and StrictMode replay does not report a close", async ({
  page,
}) => {
  const { drawer, launch } = await open(
    page,
    "strict-lifecycle",
    "no-preference",
  );
  await expect(page.getByLabel("Completed closes", { exact: true })).toHaveText(
    "0",
  );
  await drawer.getByRole("button", { name: "Done", exact: true }).click();
  const exiting = page.locator('[data-drawer="root"]');
  await expect(exiting).toHaveAttribute("data-closing", "true");
  await expect(exiting.locator('[data-drawer="frame"]')).toHaveAttribute(
    "inert",
    "",
  );
  await expect(exiting).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect(page.getByLabel("Completed closes", { exact: true })).toHaveText(
    "1",
  );
});

test("Drawer accepts a custom surface without inserting Card", async ({
  page,
}) => {
  const { drawer } = await open(page, "without-card");
  await expect(drawer.locator(".floating-card")).toHaveCount(0);
  await expect(
    drawer.getByRole("heading", { name: "Custom content" }),
  ).toBeVisible();
  await drawer
    .getByRole("button", { name: "Close drawer", exact: true })
    .click();
  await expect(drawer).toHaveCount(0);
});

test("reopening during exit cancels the pending close lifecycle", async ({
  page,
}) => {
  const { drawer, launch } = await open(page, "default", "no-preference");
  // Both in the page, so that the exit cannot end between them on a slow machine.
  const opener = await launch.elementHandle();
  await drawer
    .getByRole("button", { name: "Done", exact: true })
    .evaluate(async (done: HTMLButtonElement, launch) => {
      done.click();
      await new Promise(requestAnimationFrame);
      (launch as HTMLButtonElement).click();
    }, opener);
  await expect(page.locator('[data-drawer="root"]')).toHaveAttribute(
    "data-closing",
    "false",
  );
  await expect(
    drawer.getByRole("textbox", { name: "Task name" }),
  ).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByLabel("Completed closes", { exact: true })).toHaveText(
    "0",
  );
  await drawer.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator('[data-drawer="root"]')).toHaveCount(0);
  await expect(page.getByLabel("Completed closes", { exact: true })).toHaveText(
    "1",
  );
});

test("a key pressed while a drawer closes reaches the page", async ({
  page,
}) => {
  const { drawer, launch } = await open(page, "default", "no-preference");
  await launch.evaluate((node: HTMLElement) => {
    node.addEventListener("keydown", (event) => {
      node.dataset.keys = `${node.dataset.keys ?? ""}${event.key}`;
    });
  });
  const root = page.locator('[data-drawer="root"]');
  await root.evaluate((node) =>
    node.style.setProperty("--ui-dialog-exit-duration", "60s"),
  );
  const before = await root.boundingBox();
  await drawer.getByRole("textbox", { name: "Task name" }).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("a");
  await expect(launch).toHaveAttribute("data-keys", "a");
  await expect(root).toHaveAttribute("data-closing", "true");
  expect(await root.boundingBox()).toEqual(before);
});
