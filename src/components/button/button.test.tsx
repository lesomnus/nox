import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import {
  BorderTrailButton,
  Button,
  ConfirmButton,
  ToggleButton,
} from "../../index";

const type = (element: React.ReactElement) =>
  /<button[^>]* type="([^"]*)"/.exec(renderToStaticMarkup(element))?.[1];

it("does not submit unless it says so", () => {
  const confirm = { confirmationLabel: "Sure?", onConfirm: () => {} };
  expect(type(<Button>A</Button>)).toBe("button");
  expect(type(<Button type={undefined}>A</Button>)).toBe("button");
  expect(type(<ToggleButton>A</ToggleButton>)).toBe("button");
  expect(type(<BorderTrailButton>A</BorderTrailButton>)).toBe("button");
  expect(type(<ConfirmButton {...confirm}>A</ConfirmButton>)).toBe("button");
  expect(type(<Button type="submit">A</Button>)).toBe("submit");
  expect(
    type(
      <ConfirmButton type="submit" {...confirm}>
        A
      </ConfirmButton>,
    ),
  ).toBe("submit");
});
it("has a compact and a large size", () => {
  expect(renderToStaticMarkup(<Button size="compact">A</Button>)).toContain(
    'data-size="compact"',
  );
  expect(renderToStaticMarkup(<Button size="large">A</Button>)).toContain(
    'data-size="large"',
  );
  expect(renderToStaticMarkup(<Button>A</Button>)).not.toContain("data-size");
});
