import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import table from "../../fixtures/chats/table.json";
import { Markdown } from "./markdown";

const html = (text: string) =>
  renderToStaticMarkup(createElement(Markdown, { text }))
    .replace(/^<div class="markdown">(.*)<\/div>$/s, "$1")
    .replace(/<div class="table-area"[^>]*>(.*?)<\/div>/gs, "$1");

it("shows the table that a model answered with", () => {
  const texts = table.events.filter((e) => e.type === "text");
  const answer = html(texts.at(-1)!.delta!);
  expect(answer).toContain(
    '<table><thead><tr><th scope="col">Event</th><th scope="col">Day</th></tr></thead><tbody><tr><td>Typography review</td><td>Tuesday</td></tr>',
  );
  expect(answer).not.toContain("|");
  expect(answer).toContain(
    "<strong>Event</strong> and <strong>Day</strong>:</p>",
  );
});

it("reads the cells of a table", () => {
  expect(html("Now:\na | b\n:-: | --:\n`x | y` | **1**\n\\| |\n\nDone.")).toBe(
    '<p>Now:</p><table><thead><tr><th scope="col" style="text-align:center">a</th><th scope="col" style="text-align:end">b</th></tr></thead><tbody><tr><td style="text-align:center"><code>x | y</code></td><td style="text-align:end"><strong>1</strong></td></tr><tr><td style="text-align:center">|</td><td style="text-align:end"></td></tr></tbody></table><p>Done.</p>',
  );
  // No table without its second line, which is what a text looks like while it is written.
  expect(html("| Event | Day |")).toBe("<p>| Event | Day |</p>");
});

it("keeps lists inside of lists and what belongs to an item", () => {
  expect(html("- one\n  - two\n    more\n  - three\n- four")).toBe(
    "<ul><li>one<ul><li>two\nmore</li><li>three</li></ul></li><li>four</li></ul>",
  );
  expect(html("2. **a**\n   - b\n\n3. c\n\n   d\n\nend")).toBe(
    '<ol start="2"><li><strong>a</strong><ul><li>b</li></ul></li><li>c<p>d</p></li></ol><p>end</p>',
  );
  expect(html("- a\n1. b")).toBe(
    '<ul><li>a</li></ul><ol start="1"><li>b</li></ol>',
  );
});

it("shows code, quotes and lines, and lets nothing act", () => {
  expect(html("## Title\n> quoted\n\n---\n```tsx\n- <b>\n```")).toBe(
    "<p><strong>Title</strong></p><blockquote><p>quoted</p></blockquote><hr/><pre>- &lt;b&gt;</pre>",
  );
  expect(html("**Use `gap`** and *this*")).toBe(
    "<p><strong>Use <code>gap</code></strong> and <em>this</em></p>",
  );
  expect(html("<img src=x>")).toBe("<p>&lt;img src=x&gt;</p>");
  // Whatever comes, it ends.
  for (const odd of ["-", "- ", "|", "|\n|-|", "```", "1.\n2.", "> ", "- - a"])
    expect(html(odd)).toBeTypeOf("string");
});
