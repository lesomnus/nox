import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { expect, it } from "vitest";
import {
  AnimatedDurationDisplay,
  ColorPickerHue,
  ColorPickerRoot,
  CommentDateDivider,
  DatePicker,
  DateTime,
  DurationDisplay,
  LiquidGauge,
  ResizeHandle,
  ResourceTable,
  UIProvider,
} from "../index";

const inside = (element: React.ReactElement) =>
  renderToStaticMarkup(
    <UIProvider
      locale="ko"
      timeZone="Asia/Seoul"
      translate={(message, values) => `[${message}${values?.count ?? ""}]`}
    >
      {element}
    </UIProvider>,
  );

it.each([
  ["Load more", <ResourceTable label="A" columns={[]} onMore={() => {}} />],
  [
    "Retry",
    <ResourceTable label="A" columns={[]} error="No" onRetry={() => {}} />,
  ],
  [
    "Resize panes",
    <ResizeHandle value={1} min={0} max={2} onChange={String} />,
  ],
  ["Remaining", <LiquidGauge value={4} />],
  ["Date unavailable", <DateTime />],
  ["Invalid date", <DateTime value="x" />],
  ["Duration unavailable", <DurationDisplay />],
  ["{count} milliseconds5", <DurationDisplay durationMs={5} />],
  [
    "Hue",
    <ColorPickerRoot label="A">
      <ColorPickerHue />
    </ColorPickerRoot>,
  ],
])("takes %s from the provider", (message, element) => {
  expect(inside(element)).toContain(`[${message}]`);
});

it("prefers the property to the provider", () => {
  const html = inside(
    <ResizeHandle label="Width" value={1} min={0} max={2} onChange={String} />,
  );
  expect(html).toContain('aria-label="Width"');
});

it("has the units of a duration as a property", () => {
  const text = (element: React.ReactElement) =>
    inside(element).replace(/<[^>]*>/g, "");
  const units = ["일", "시", "분"] as const;
  expect(text(<DurationDisplay durationMs={90_000_000} units={units} />)).toBe(
    "01일01시00분",
  );
  expect(
    text(<AnimatedDurationDisplay durationMs={90_000_000} units={units} />),
  ).toMatch(/일.*시.*분/);
});

it("uses the language and the zone of the provider for dates", () => {
  const evening = "2026-10-20T15:30:00Z";
  expect(inside(<DateTime value={evening} />)).toContain("+");
  const text = (element: React.ReactElement) =>
    inside(element).replace(/<[^>]*>/g, "");
  expect(text(<DateTime value={evening} />)).toBe("2026-10-21T00:30:00+09:00");
  expect(text(<CommentDateDivider value={evening} />)).toBe("2026년 10월 21일");
  // 23:30 and 00:30 in Seoul are on one day in UTC.
  expect(
    text(
      <CommentDateDivider value={evening} previous="2026-10-20T14:30:00Z" />,
    ),
  ).not.toBe("");
  expect(
    text(
      <CommentDateDivider value={evening} previous="2026-10-20T15:10:00Z" />,
    ),
  ).toBe("");
  expect(text(<DatePicker label="Day" defaultValue="2026-10-20" />)).toContain(
    "월",
  );
});

/** Words that a person can read or hear, written into a component. */
function fixedTexts(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const named =
    /^(aria-(label|description|roledescription)|title|alt|placeholder|\w*[lL]abel)$/;
  const literal = (node?: ts.Node): string => {
    if (!node) return "";
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isJsxExpression(node)) return literal(node.expression);
    if (ts.isTemplateExpression(node))
      return [node.head, ...node.templateSpans.map((span) => span.literal)]
        .map((part) => part.text)
        .join("");
    if (ts.isConditionalExpression(node))
      return literal(node.whenTrue) + literal(node.whenFalse);
    if (ts.isBinaryExpression(node)) return literal(node.right);
    return "";
  };
  const visit = (node: ts.Node) => {
    const text = ts.isJsxText(node)
      ? node.text
      : ts.isJsxAttribute(node) && named.test(node.name.getText())
        ? literal(node.initializer)
        : ts.isBindingElement(node) &&
            named.test((node.propertyName ?? node.name).getText())
          ? literal(node.initializer)
          : "";
    // One word in small letters is a value such as "raised".
    if (/[a-z]{2}/i.test(text) && !/^[a-z]+$/.test(text))
      found.push(`${file}: ${text.trim()}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

it("has no text in a component that an app cannot replace", () => {
  const files = ["components", "primitives", "editor", "terminal"].flatMap(
    (folder) =>
      readdirSync(`src/${folder}`, { recursive: true, encoding: "utf8" })
        .filter((name) => /(?<!\.stories|\.test)\.tsx$/.test(name))
        .map((name) => `src/${folder}/${name}`),
  );
  expect(files.length).toBeGreaterThan(80);
  expect(files.flatMap(fixedTexts)).toEqual([]);
});
