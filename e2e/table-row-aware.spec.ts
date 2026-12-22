import { expect, test, type Locator } from "@playwright/test";

async function color(control: Locator) {
  return control.evaluate((node) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.fillStyle = getComputedStyle(node).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  });
}
// Focus and background transitions have independent durations.
async function backgroundDuration(control: Locator) {
  return control.evaluate((node) => {
    const style = getComputedStyle(node);
    const properties = style.transitionProperty.split(", ");
    const durations = style.transitionDuration.split(", ");
    const index = Math.max(
      properties.lastIndexOf("background-color"),
      properties.lastIndexOf("all"),
    );
    return index < 0 ? "0s" : durations[index % durations.length];
  });
}

async function settle(row: Locator) {
  await row.evaluate(async (node) => {
    await Promise.all(
      node
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
}

for (const theme of ["dark", "light"] as const) {
  test(`table buttons automatically preserve their bases and accumulate selection while hovered in ${theme}`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=components-table--row-aware-buttons&viewMode=story&globals=theme:${theme}`,
    );
    const table = page.getByRole("table", { name: "Row-aware buttons" });
    const direction = theme === "dark" ? 1 : -1;
    const hoverDeltas: number[] = [];
    for (const name of ["Default base", "Custom base"]) {
      const row = table.getByRole("row", { name: new RegExp(name) });
      const button = row.getByRole("button", { name: "Action", exact: true });
      const link = row.getByRole("link", { name: "Workspace", exact: true });
      const independent = row.getByRole("button", { name: "Independent" });
      await page.mouse.move(0, 0);
      const base = await color(button),
        standalone = await color(independent);
      expect(await color(link)).toEqual(base);
      const duration = await backgroundDuration(button);
      expect(duration).not.toBe("0s");
      expect(await backgroundDuration(row)).toBe(duration);
      await row.getByRole("rowheader", { name }).hover();
      await settle(row);
      const hover = await color(button);
      expect(direction * (hover[0]! - base[0]!)).toBeGreaterThan(0);
      expect(await color(link)).toEqual(hover);
      expect(await color(independent)).toEqual(standalone);
      hoverDeltas.push(hover[0]! - base[0]!);
      // Keep the pointer in this row while selection changes by keyboard.
      const checkbox = row.getByRole("checkbox", { name: `Select ${name}` });
      await checkbox.focus();
      await checkbox.press("Space");
      await expect(row).toHaveAttribute("aria-selected", "true");
      await settle(row);
      const selected = await color(button);
      expect(direction * (selected[0]! - hover[0]!)).toBeGreaterThan(0);
      expect(await color(link)).toEqual(selected);
      expect(await color(independent)).toEqual(standalone);
      await button.hover();
      await settle(row);
      expect(
        direction * ((await color(button))[0]! - selected[0]!),
      ).toBeGreaterThan(0);
      await link.hover();
      await settle(row);
      expect(
        direction * ((await color(link))[0]! - selected[0]!),
      ).toBeGreaterThan(0);
      await checkbox.focus();
      await checkbox.press("Space");
      await row.getByRole("rowheader", { name }).hover();
      await settle(row);
      expect(await color(button)).toEqual(hover);
    }
    expect(hoverDeltas[0]).toBe(hoverDeltas[1]);
  });

  test(`segmented controls automatically follow row hover and selection in ${theme}`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=components-table--row-aware-buttons&viewMode=story&globals=theme:${theme}`,
    );
    const row = page.getByRole("row", { name: /Default base/ });
    const control = row.getByRole("radiogroup", {
      name: "Mode for Default base",
    });
    const indicator = control.locator(".segment-indicator");
    const button = row.getByRole("button", { name: "Action", exact: true });
    const base = await color(control);
    const active = await color(indicator);
    const bounds = await control.boundingBox();

    await row.getByRole("rowheader", { name: "Default base" }).hover();
    await settle(row);
    const hovered = await color(control);
    expect(hovered).toEqual(await color(button));
    expect(hovered).not.toEqual(base);
    expect(hovered).not.toEqual(await color(row));
    expect(await color(indicator)).toEqual(active);
    expect(await control.boundingBox()).toEqual(bounds);
    await control.getByRole("radio", { name: "Edit" }).check();
    await expect(control.getByRole("radio", { name: "Edit" })).toBeChecked();

    const checkbox = row.getByRole("checkbox", { name: "Select Default base" });
    await checkbox.press("Space");
    await expect(row).toHaveAttribute("aria-selected", "true");
    await settle(row);
    const selectedHover = await color(control);
    expect(selectedHover).toEqual(await color(button));
    expect(selectedHover).not.toEqual(hovered);
    const selectedActive = await color(indicator);
    expect(
      selectedActive.map((channel, index) => channel - selectedHover[index]!),
    ).toEqual(active.map((channel, index) => channel - hovered[index]!));

    const otherRow = page.getByRole("row", { name: /Custom base/ });
    const otherControl = otherRow.getByRole("radiogroup", {
      name: "Mode for Custom base",
    });
    expect(await color(otherControl)).toEqual(base);
    await otherRow.getByRole("rowheader", { name: "Custom base" }).hover();
    await settle(otherRow);
    expect(await color(otherControl)).toEqual(hovered);
    await settle(row);
    expect(await color(control)).toEqual(await color(button));
    expect(await color(control)).not.toEqual(selectedHover);
    expect(await color(control)).not.toEqual(base);
    expect(await color(indicator)).toEqual(selectedActive);
    expect(await control.boundingBox()).toEqual(bounds);
    await checkbox.press("Space");
    await expect(row).toHaveAttribute("aria-selected", "false");
    await settle(row);
    expect(await color(control)).toEqual(base);
    expect(await color(indicator)).toEqual(active);
  });

  test(`table LinkButton keeps distinct row and link hover feedback in ${theme}`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=components-linkbutton--table-rows&viewMode=story&globals=theme:${theme}`,
    );
    const table = page.getByRole("table", { name: "Sessions" });
    const direction = theme === "dark" ? 1 : -1;
    const bases: number[] = [];
    for (const [state, name] of [
      ["Working", "Release notes oak"],
      ["Stopped", "Review changes seal"],
    ]) {
      const row = table.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: state, exact: true }),
      });
      const link = row.getByRole("link", { name, exact: true });
      const stateCell = row.getByRole("rowheader", {
        name: state,
        exact: true,
      });
      await page.mouse.move(0, 0);
      await settle(row);
      const bounds = await link.boundingBox();
      const base = (await color(link))[0]!;
      bases.push(base);
      await stateCell.hover();
      await settle(row);
      const hovered = (await color(link))[0]!;
      expect(direction * (hovered - base)).toBeGreaterThan(0);
      await row.getByRole("checkbox").press("Space");
      await expect(row).toHaveAttribute("aria-selected", "true");
      await settle(row);
      const selected = (await color(link))[0]!;
      expect(direction * (selected - hovered)).toBeGreaterThan(0);
      await link.hover();
      await settle(row);
      expect(direction * ((await color(link))[0]! - selected)).toBeGreaterThan(
        0,
      );
      expect(await link.boundingBox()).toEqual(bounds);
    }
    expect(direction * (bases[0]! - bases[1]!)).toBeGreaterThan(0);
    await table
      .getByRole("link", { name: "Review changes seal" })
      .press("Enter");
    await expect(page).toHaveURL(/#seal$/);
  });
}

test("row-aware background feedback respects reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(
    "/iframe.html?id=components-table--row-aware-buttons&viewMode=story",
  );
  const row = page.getByRole("row", { name: /Default base/ });
  for (const control of [
    row,
    row.getByRole("button", { name: "Action", exact: true }),
    row.getByRole("radiogroup"),
  ]) {
    expect(await backgroundDuration(control)).toBe("0s");
  }
});
