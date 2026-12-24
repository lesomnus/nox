import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Stack } from "./stack/stack";
import { Text } from "./text/text";
import { Grid } from "./grid/grid";
import { Divider } from "./divider/divider";
it("renders native, wrapper-free elements with pixels, tokens and caller styles", () => {
  const html = renderToStaticMarkup(
    <Stack direction="row" gap={8} padding="md" wrap style={{ width: 300 }}>
      <Text as="h2">Title</Text>
    </Stack>,
  );
  expect(html).toContain("gap:8px");
  expect(html).toContain("padding:calc(var(--ui-space, 4px) * 3)");
  expect(html).toContain("flex-wrap:wrap");
  expect(html).toContain("width:300px");
  expect(html).toContain("<h2");
  expect(html).not.toContain("data-nox-node");
});
it("renders equal tracks and semantic separators", () => {
  const html = renderToStaticMarkup(
    <Grid columns={2}>
      <Divider vertical />
    </Grid>,
  );
  expect(html).toContain("repeat(2, minmax(0, 1fr))");
  expect(html).toContain('aria-orientation="vertical"');
});
