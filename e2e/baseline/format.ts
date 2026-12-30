import type { Item } from "./measure";

/** The elements of each story. */
export type Stories = Map<string, Item[]>;

/** One line per element, and every combination of styles only once at the top. */
export function write(stories: Stories) {
  const names = new Map<string, string>();
  const body: string[] = [];
  for (const [id, items] of stories) {
    body.push("", `# ${id}`);
    for (const { depth, tag, box, style } of items) {
      if (!names.has(style)) names.set(style, `s${names.size}`);
      body.push(
        `${"  ".repeat(depth)}${tag} ${box.join(" ")} ${names.get(style)}`,
      );
    }
  }
  const styles = [...names].map(([style, name]) => `${name} ${style}`.trim());
  return `${[...styles, ...body].join("\n")}\n`;
}

export function read(text: string): Stories {
  const [head, ...sections] = text.split("\n\n# ");
  const styles = new Map(
    head.split("\n").map((line) => {
      const [, name, style] = /^(\S+) ?(.*)$/.exec(line)!;
      return [name, style];
    }),
  );
  return new Map(
    sections.map((section) => {
      const [id, ...lines] = section.trimEnd().split("\n");
      const items = lines.map((line): Item => {
        const [tag, ...rest] = line.trimStart().split(" ");
        return {
          depth: (line.length - line.trimStart().length) / 2,
          tag,
          box: rest.slice(0, 4).map(Number) as Item["box"],
          style: styles.get(rest[4])!,
        };
      });
      return [id, items];
    }),
  );
}

/** Text can be a fraction of a pixel wider with another font renderer. */
const tolerance = 1;

/** A centered element has the rest of the space as its margin. */
const sameMargin = (key: string, a = "0px", b = "0px") =>
  key.startsWith("margin") &&
  Math.abs(parseFloat(a) - parseFloat(b)) <= tolerance;

const declarations = (style: string) =>
  new Map(
    (style ? style.split("; ") : []).map((line) => {
      const at = line.indexOf(": ");
      return [line.slice(0, at), line.slice(at + 2)];
    }),
  );

/** What is different, in words that name the story, the element and the property. */
export function compare(before: Stories, now: Stories) {
  const problems: string[] = [];
  for (const [id, expected] of before) {
    const actual = now.get(id);
    if (!actual) {
      problems.push(`${id}: the story is gone`);
      continue;
    }
    // Another tag alone looks the same. If it does not, its styles say so.
    const at = expected.findIndex(({ depth }, i) => depth !== actual[i]?.depth);
    if (at >= 0 || expected.length !== actual.length) {
      const place = at < 0 ? expected.length : at;
      const tag = (items: Item[]) => items[place]?.tag ?? "missing";
      problems.push(
        `${id}: there is another structure at element ${place}, which was ${tag(expected)} and is ${tag(actual)}`,
      );
      continue;
    }
    expected.forEach((item, i) => {
      const other = actual[i];
      const name = `${id}: ${item.tag} (element ${i})`;
      if (item.box.some((n, k) => Math.abs(n - other.box[k]) > tolerance))
        problems.push(`${name} was at ${item.box} and is at ${other.box}`);
      if (item.style === other.style) return;
      const [old, now] = [declarations(item.style), declarations(other.style)];
      for (const key of new Set([...old.keys(), ...now.keys()]))
        if (
          old.get(key) !== now.get(key) &&
          !sameMargin(key, old.get(key), now.get(key))
        )
          problems.push(
            `${name} ${key} was ${old.get(key) ?? "unset"} and is ${now.get(key) ?? "unset"}`,
          );
    });
  }
  return problems;
}
