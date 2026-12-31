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
describe("a list without rows", () => {
  const states = { empty: "No members", error: "No answer", pending: true };
  it("says that they are on their way, then that there are none", () => {
    const waiting = html(<List {...states} error={undefined} />);
    expect(waiting).toMatch(/^<ul role="list" aria-busy="true"/);
    expect(waiting.match(/<li [^>]*aria-hidden="true"/g)).toHaveLength(3);
    expect(waiting).not.toContain("No members");
    const none = html(<List empty="No members">{[]}</List>);
    expect(none).toMatch(/<li [^>]*>.*No members.*<\/li>/);
    expect(none).not.toContain("aria-busy");
    expect(html(<List>{[]}</List>)).toMatch(/^<ul[^>]*><\/ul>$/);
  });
  it("says what went wrong instead, with a way to try again", () => {
    const failed = html(<List {...states} onRetry={nothing} />);
    expect(failed).toMatch(/role="alert"[^>]*>.*No answer.*Retry/);
    expect(failed).not.toContain("No members");
    expect(html(<List error="No answer" />)).not.toContain("Retry");
  });
  it("keeps the rows that are there", () => {
    const output = html(
      <List {...states} error={undefined}>
        <ListItem title="Lin" />
      </List>,
    );
    expect(output).toContain('aria-busy="true"');
    expect(output.match(/<li/g)).toHaveLength(1);
    // Nothing to choose from is not a listbox, which needs options.
    const choice = { selection: "single", value: null, onValueChange: nothing };
    expect(html(<List {...(choice as object)} empty="None" />)).toMatch(
      /^<ul role="list"/,
    );
  });
});
