import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createServer,
  defaultClientConditions,
  type ViteDevServer,
} from "vite";
import { cases, source, unused } from "./fixtures/presets/cases";

const root = resolve("e2e/fixtures/presets");
const widths = [320, 480, 960];
let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  const written = resolve(root, "presets.generated.tsx");
  server = await createServer({
    configFile: false,
    root,
    logLevel: "error",
    cacheDir: resolve("node_modules/.vite-presets"),
    server: { host: "127.0.0.1", port: 0, fs: { allow: [resolve(".")] } },
    resolve: {
      conditions: ["nox-source", ...defaultClientConditions],
      dedupe: ["react", "react-dom"],
    },
    esbuild: { jsx: "automatic" },
    optimizeDeps: {
      // A scan would look for the module that only the plugin has.
      entries: [],
      include: ["react", "react-dom/client", "react/jsx-dev-runtime"],
      exclude: ["@lesomnus/nox"],
    },
    plugins: [
      {
        name: "palette-presets",
        enforce: "pre",
        resolveId: (id) =>
          id.endsWith("/presets.generated") ? written : undefined,
        load: (id) => (id === written ? source : undefined),
      },
    ],
  });
  await server.listen();
  url = server.resolvedUrls!.local[0];
});
test.afterAll(() => server.close());

/** What each element is and where it is, also in dialogs, which leave the frame. */
async function layout(page: Page, side: string, name: string, width: number) {
  await page.goto(
    `${url}?side=${side}&case=${encodeURIComponent(name)}&width=${width}`,
  );
  await page
    .locator("[data-frame] > *, dialog")
    .first()
    .waitFor({ state: "attached" });
  return page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 3; i++)
      await new Promise((done) => requestAnimationFrame(done));
    // One that never ends, such as of a Spinner, has no last picture.
    for (const animation of document.getAnimations())
      if (animation.effect?.getComputedTiming().endTime === Infinity)
        animation.cancel();
      else animation.finish();
    const lines: string[] = [];
    const visit = (node: Element, depth: number) => {
      if (/^(style|script)$/.test(node.localName)) return;
      const { x, y, width, height } = node.getBoundingClientRect();
      const box = [x, y, width, height].map((n) => +n.toFixed(1)).join(" ");
      lines.push(`${"  ".repeat(depth)}${node.localName} ${box}`);
      if (node.localName !== "svg")
        for (const child of node.children) visit(child, depth + 1);
    };
    for (const node of document.body.children) visit(node, 0);
    return lines;
  });
}

test("every entry of the palette is compared", () => {
  expect(unused).toEqual([]);
});

test.use({
  viewport: { width: 1000, height: 800 },
  contextOptions: { reducedMotion: "reduce" },
});
for (const name of Object.keys(cases))
  test(`${name} is laid out like code written by hand`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const width of widths) {
      const preset = await layout(page, "preset", name, width);
      const hand = await layout(page, "hand", name, width);
      expect(preset, `${width}px`).toEqual(hand);
      expect(preset.length, "elements to compare").toBeGreaterThan(2);
    }
    expect(errors).toEqual([]);
  });
