import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { List, ListItem } from "./list";

const nothing = () => {};

describe("a list that shows records", () => {
  it("has the meaning of a list, also in Safari", () => {
    const output = html(
      <List aria-label="People" className="host">
        <ListItem title="Lin" className="row" id="lin" />
      </List>,
    );
    expect(output).toMatch(
      /^<ul role="list" aria-label="People" class="[^"]* host"/,
    );
    expect(output).toMatch(/<li id="lin" class="[^"]* row"/);
    expect(output).not.toMatch(/tabindex|<a |<button|aria-selected/);
  });
  it("makes the title a link or a button, beside the actions", () => {
    const link = html(
      <ListItem
        title="Lin"
        href="/lin"
        target="_blank"
        aria-current="page"
        actions={<button>Edit</button>}
      />,
    );
    expect(link).toMatch(
      /<a aria-current="page"[^>]* href="\/lin" target="_blank">Lin<\/a>/,
    );
    expect(link).toMatch(/<\/a>[\s\S]*<button>Edit<\/button>/);
    const button = html(<ListItem title="Lin" onClick={nothing} disabled />);
    expect(button).toMatch(/<button[^>]* type="button" disabled="">Lin</);
    const blocked = html(<ListItem title="Lin" href="/lin" disabled />);
    expect(blocked).toMatch(/<a[^>]* role="link" aria-disabled="true">Lin/);
    expect(blocked).not.toContain("href");
  });
  it("shows the whole text of a truncated line as a hint", () => {
    expect(html(<ListItem title="Lin" description="Mail" />)).toMatch(
      /title="Lin"[\s\S]*title="Mail"/,
    );
    expect(html(<ListItem title="Lin" truncate={false} />)).not.toContain(
      "title=",
    );
  });
});

describe("a list to choose from", () => {
  const rows = (
    <>
      <ListItem value="a" title="A" actions={<button>Edit</button>} href="/a" />
      <ListItem value="b" title="B" disabled />
    </>
  );
  it("is a listbox with options and nothing to press in them", () => {
    const output = html(
      <List
        aria-label="Plan"
        selection="single"
        value="a"
        onValueChange={nothing}
      >
        {rows}
      </List>,
    );
    expect(output).toMatch(/^<ul role="listbox" aria-label="Plan"/);
    expect(output).toMatch(/<li role="option" aria-selected="true"/);
    expect(output).toMatch(
      /<li role="option" aria-selected="false" aria-disabled="true"/,
    );
    expect(output).not.toMatch(/<a |<button/);
  });
  it("shows a box in each row for several", () => {
    const output = html(
      <List selection="multiple" value={["a"]} onValueChange={nothing}>
        {rows}
      </List>,
    );
    expect(output).toContain('aria-multiselectable="true"');
    expect(output.match(/data-checked="true"/g)).toHaveLength(1);
  });
});
