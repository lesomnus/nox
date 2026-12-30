import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import {
  Box,
  Container,
  Divider,
  Grid,
  GridItem,
  Icon,
  Image,
  Layer,
  LayerItem,
  Spacer,
  Stack,
  Text,
  space,
  spacing,
  themeTokens,
} from "../index";

const html = (element: ReactElement) => renderToStaticMarkup(element);

it("renders native, wrapper-free elements with pixels, tokens and caller styles", () => {
  const output = html(
    <Stack
      direction="row"
      gap={8}
      padding="md"
      wrap
      id="row"
      className="host"
      style={{ width: 300 }}
    >
      <Text as="h2">Title</Text>
    </Stack>,
  );
  expect(output).toContain("--nox-gap:8px");
  expect(output).toContain("--nox-padding:calc(var(--ui-space, 4px) * 3)");
  expect(output).toMatch(/class="[^"]*_wrap_[^"]* host"/);
  expect(output).toContain("width:300px");
  expect(output).toContain('id="row"');
  expect(output.match(/<div/g)).toHaveLength(1);
  expect(output).toContain("<h2");
  expect(output).not.toContain("data-nox-node");
});

it("adds nothing for props that are not set", () => {
  expect(html(<Box />)).toMatch(/^<div class="_box_\w+"><\/div>$/);
  expect(html(<Stack gap={undefined} padding="" />)).not.toContain("style");
});

describe("tokens", () => {
  it("accepts names and raw values", () => {
    expect(space("sm")).toBe(themeTokens.space.sm);
    expect(space(7)).toBe(7);
    expect(space("2rem")).toBe("2rem");
    const output = html(
      <Box radius="lg" background="surface" border="line" color="tomato" />,
    );
    expect(output).toContain("--nox-radius:var(--ui-section-radius)");
    expect(output).toContain("--nox-background:var(--ui-section-background)");
    expect(output).toContain("--nox-border:1px solid var(--ui-shade-48)");
    expect(output).toContain("--nox-color:tomato");
    expect(html(<Box border="2px dashed red" />)).toContain("2px dashed red");
  });
  it("keeps the spacing scale and its CSS in step", () => {
    for (const [name, multiple] of Object.entries(spacing))
      expect(themeTokens.space[name as keyof typeof spacing]).toBe(
        `calc(var(--ui-space, 4px) * ${multiple})`,
      );
    // Names inherited from Object are ordinary CSS values, not tokens.
    expect(space("constructor")).toBe("constructor");
  });
});

describe("sizing", () => {
  it("distinguishes fill, hug, fixed and CSS sizes on each axis", () => {
    const output = html(<Box width="fill" height="hug" />);
    expect(output).toContain("_widthFill_");
    expect(output).toContain("_heightHug_");
    expect(html(<Box width={96} />)).toMatch(/_widthFixed_.*--nox-width:96px/);
    expect(html(<Box width="50%" />)).not.toContain("Fixed");
  });
  it("lets a child state its own exception", () => {
    const output = html(
      <Text width="fill" grow={2} shrink={0} alignSelf="end">
        A
      </Text>,
    );
    expect(output).toContain("--nox-grow:2");
    expect(output).toContain("--nox-shrink:0");
    expect(output).toContain("--nox-align-self:end");
  });
});

describe("Grid", () => {
  it("builds equal, fixed and flexible tracks", () => {
    expect(html(<Grid columns={2} />)).toContain("repeat(2, minmax(0, 1fr))");
    expect(html(<Grid columns={[120, "1fr", "auto"]} />)).toContain(
      "--nox-columns:120px minmax(0, 1fr) auto",
    );
    expect(html(<Grid columns="1fr 2fr" />)).toContain("--nox-columns:1fr 2fr");
  });
  it("places items explicitly only when asked", () => {
    expect(html(<GridItem>A</GridItem>)).not.toContain("style");
    const output = html(<GridItem column={2} row={1} span={2} rowSpan={3} />);
    for (const value of [
      "column-start:2",
      "row-start:1",
      "span:2",
      "row-span:3",
    ])
      expect(output).toContain("--nox-" + value);
  });
});

it("maps text appearance separately from its element", () => {
  const output = html(
    <Text as="h3" variant="muted" lines={2} color="danger" size="sm">
      A
    </Text>,
  );
  expect(output).toContain("<h3");
  expect(output).toContain("--nox-lines:2");
  expect(output).toContain("--nox-color:var(--ui-action-error-color)");
  // A native color attribute has no effect on these elements.
  expect(output).not.toContain(' color="');
  // One line wins over a line count.
  expect(html(<Text truncate lines={3} />)).not.toContain("--nox-lines");
});

it("separates semantic and decorative lines", () => {
  expect(html(<Divider vertical />)).toContain(
    'role="separator" aria-orientation="vertical"',
  );
  expect(html(<Divider decorative />)).toContain('role="presentation"');
  expect(html(<Divider decorative />)).not.toContain("aria-orientation");
  expect(html(<Spacer />)).toContain('aria-hidden="true"');
});

it("anchors layer items to edges and centers", () => {
  const item = (props: Parameters<typeof LayerItem>[0]) =>
    html(
      <Layer>
        <LayerItem {...props} />
      </Layer>,
    );
  expect(item({ anchor: "bottom-right", x: 4, y: 8 })).toContain(
    "--nox-inset:auto 4px 8px auto",
  );
  expect(item({ anchor: "center" })).toContain("--nox-shift:-50%, -50%");
  expect(item({ anchor: "top", y: 6 })).toContain(
    "--nox-inset:6px auto auto calc(50% + 0px)",
  );
});

it("keeps native image attributes and shows a placeholder until loaded", () => {
  const output = html(
    <Image alt="" src="/a.png" width={96} height={64} placeholder="raised" />,
  );
  expect(output).toContain('width="96"');
  expect(output).toContain('alt=""');
  expect(output).toContain('data-loading="true"');
  expect(html(<Image alt="" src="/a.png" />)).not.toContain("data-loading");
});

it("treats an unlabeled icon as decoration", () => {
  expect(html(<Icon name="add" />)).toContain('aria-hidden="true"');
  const labelled = html(<Icon name="add" label="Added" />);
  expect(labelled).toContain('aria-label="Added"');
  expect(labelled).not.toContain("aria-hidden");
});

it("bounds content without counting its gutters", () => {
  expect(html(<Container maxWidth={480} gutter="lg" />)).toContain(
    "--nox-content-max:480px;--nox-gutter:calc(var(--ui-space, 4px) * 4)",
  );
});

it("a side of the padding has a property and a class of its own", () => {
  const output = html(<Box padding={8} paddingLeft="md" paddingBottom={0} />);
  expect(output).toContain("--nox-padding:8px");
  expect(output).toContain("--nox-padding-left:calc(var(--ui-space, 4px) * 3)");
  expect(output).toContain("--nox-padding-bottom:0px");
  expect(output).not.toContain("--nox-padding-top");
});

describe("the element of a container", () => {
  it("is the one of as, and a list keeps its role", () => {
    expect(html(<Box as="main" />)).toMatch(/^<main /);
    expect(html(<Stack as="ul" />)).toMatch(/^<ul role="list"/);
    expect(html(<Grid as="section" />)).toMatch(/^<section /);
    expect(html(<Container as="footer" />)).toMatch(/^<footer /);
    expect(html(<Stack />)).toMatch(/^<div /);
  });
});
it("draws one side of a border and sticks to an edge", () => {
  const output = html(
    <Box borderBottom="line" sticky="top" stickyOffset="3xl" />,
  );
  expect(output).toMatch(/--nox-border-bottom:1px solid/);
  expect(output).toMatch(/class="[^"]*stickyTop/);
  expect(output).toContain(
    "--nox-sticky-offset:calc(var(--ui-space, 4px) * 12)",
  );
  expect(output).not.toMatch(/ (sticky|borderBottom)=/i);
});
