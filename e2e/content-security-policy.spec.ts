import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";

// An app with a strict policy that uses the compiled package. See docs/content-security-policy.md,
// which has the same policies.
const root = resolve("node_modules/.cache/nox-csp");
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
const app = `
import { createRoot } from "react-dom/client";
import * as Nox from "@lesomnus/nox";
const { Box, Stack, Text, Button, Card, Switch, Progress, Slider, DatePicker, ValueMenu, Dialog, Tooltip } = Nox;
const more = location.search === "?pictures";
createRoot(document.getElementById("root")).render(
  <Nox.UIProvider>
    <Box background="canvas" color="text" padding="lg">
      <Stack gap="md" below={[{ width: 480, gap: "sm" }]}>
        <Text as="h1">Stock</Text>
        <Text as="code">a-1</Text>
        <Button effect="sparkle">Save</Button>
        <Card title="Card">Text</Card>
        <Switch aria-label="On" defaultChecked />
        <Progress value={40} aria-label="Done" />
        <Slider label="Gain" defaultValue={2} min={0} max={10} />
        <DatePicker label="Date" defaultValue="2026-10-24" />
        <ValueMenu label="Kind" value="a" options={[{ value: "a", label: "Laptop" }]} choose={() => {}} />
        <Dialog open onClose={() => {}} aria-label="Open"><p>In a dialog</p></Dialog>
        {more && <Nox.FileChip loading>report.md</Nox.FileChip>}
        {more && <Nox.SkeletonGroup><Nox.Skeleton width={80} height={20} /></Nox.SkeletonGroup>}
      </Stack>
    </Box>
  </Nox.UIProvider>,
);
`;
let server: Server;
let policy = "";
const at = (path: string) =>
  `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;

test.beforeAll(async () => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  for (const [name, sheet] of [
    ["index", "styles.css"],
    ["core", "styles-core.css"],
  ]) {
    writeFileSync(
      join(root, `${name}.html`),
      `<!doctype html><title>${name}</title><div id="root"></div><script type="module" src="/${name}.jsx"></script>`,
    );
    writeFileSync(
      join(root, `${name}.jsx`),
      `import "@lesomnus/nox/${sheet}";${app}`,
    );
  }
  await build({
    root,
    configFile: false,
    logLevel: "error",
    esbuild: { jsx: "automatic" },
    build: {
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: ["index", "core"].map((name) => join(root, `${name}.html`)),
      },
    },
  });
  server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, "http://localhost");
    try {
      const file = readFileSync(join(root, "dist", pathname));
      res
        .writeHead(200, {
          "content-type": TYPES[extname(pathname)] ?? "text/plain",
          "content-security-policy": policy,
        })
        .end(file);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
test.afterAll(() => {
  server?.close();
  rmSync(root, { recursive: true, force: true });
});

/** What the policy held back on a page, once everything on it was used. */
async function heldBack(page: Page, path: string) {
  await page.addInitScript(() => {
    const held: string[] = ((window as any).held = []);
    document.addEventListener("securitypolicyviolation", (e) =>
      held.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
  await page.goto(at(path));
  await expect(page.getByText("In a dialog")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  return [...new Set(await page.evaluate(() => (window as any).held))];
}
const fontsOf = (page: Page) =>
  page.evaluate(() =>
    [...document.fonts]
      .filter(({ status }) => status === "loaded")
      .map(({ family }) => family.replaceAll('"', "")),
  );

test("the default style sheet needs nothing but the own origin", async ({
  page,
}) => {
  policy = "default-src 'self'";
  expect(await heldBack(page, "/index.html")).toEqual([]);
  expect(await fontsOf(page)).toContain("Geist Variable");
});

test("the core style sheet names no font", async ({ page }) => {
  policy = "default-src 'self'; font-src 'none'";
  expect(await heldBack(page, "/core.html")).toEqual([]);
  expect(await page.evaluate(() => document.fonts.size)).toBe(0);
  const token = (name: string) =>
    page.evaluate(
      (name) => getComputedStyle(document.body).getPropertyValue(name),
      name,
    );
  expect(await token("--ui-brand-color")).toBe("#d9ff30");
});

test("some components draw small pictures, which come from the style sheet", async ({
  page,
}) => {
  policy = "default-src 'self'";
  expect(await heldBack(page, "/index.html?pictures")).toEqual([
    "img-src data",
  ]);
  policy = "default-src 'self'; img-src 'self' data:";
  expect(await heldBack(page, "/index.html?pictures")).toEqual([]);
});
