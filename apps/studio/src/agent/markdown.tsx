import { Fragment, type CSSProperties, type ReactNode } from "react";

const inline = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/;
/** Code, bold and italics. Everything else stays text, so nothing in it can act. */
export function Inline({ text }: { text: string }) {
  return text.split(inline).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
    if (part.startsWith("`"))
      return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**"))
      return (
        <strong key={index}>
          <Inline text={part.slice(2, -2)} />
        </strong>
      );
    return <em key={index}>{part.slice(1, -1)}</em>;
  });
}

const item = /^(\s*)(?:[-*+]|(\d+)[.)])\s+/;
const fence = /^\s*```/;
const heading = /^\s{0,3}#{1,6}\s+/;
const quote = /^\s{0,3}>\s?/;
const rule = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** The line below the head of a table, which also says where the text of a column goes. */
const divider = /^\s*\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?\s*)?$/;
const begins = (line: string) =>
  [item, fence, heading, quote, rule].some((block) => block.test(line));

/** The cells of a line, where neither `\|` nor one in code is a border. */
function cellsOf(line: string) {
  const cells = [""];
  for (const [part] of line.trim().matchAll(/`[^`]*`|\\\||\||[^`\\|]+|./g))
    if (part === "|") cells.push("");
    else cells[cells.length - 1] += part.replace("\\|", "|");
  if (!cells[0].trim()) cells.shift();
  if (cells.length > 1 && !cells.at(-1)!.trim()) cells.pop();
  return cells.map((cell) => cell.trim());
}

function Table({
  head,
  rows,
  line,
}: Record<"head" | "line", string> & { rows: string[] }) {
  const sides = cellsOf(line).map((cell): CSSProperties | undefined =>
    cell.endsWith(":")
      ? { textAlign: cell.startsWith(":") ? "center" : "end" }
      : undefined,
  );
  const names = cellsOf(head);
  return (
    // Wide ones scroll on their own, also with the keyboard.
    <div className="table-area" tabIndex={0} data-nox-focus-ring="">
      <table>
        <thead>
          <tr>
            {names.map((cell, i) => (
              <th key={i} scope="col" style={sides[i]}>
                <Inline text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const cells = cellsOf(row);
            return (
              <tr key={i}>
                {names.map((_, at) => (
                  <td key={at} style={sides[at]}>
                    <Inline text={cells[at] ?? ""} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Takes the lines of a list from the front, with everything that is inside of its items. */
function takeList(lines: string[]) {
  const [, space, start] = item.exec(lines[0])!;
  const items: string[][] = [];
  while (lines.length) {
    const [line] = lines;
    const found = item.exec(line);
    const inside = indentOf(line) > space.length;
    if (found && !inside && !!found[2] === !!start)
      items.push([line.slice(found[0].length)]);
    else if (!line.trim()) {
      // An empty line can be between two items or two paragraphs of one.
      const next = lines.find((l) => l.trim());
      const goesOn =
        next !== undefined &&
        (indentOf(next) > space.length ||
          (indentOf(next) === space.length &&
            !!item.exec(next) &&
            !!item.exec(next)![2] === !!start));
      if (!goesOn) break;
      items.at(-1)!.push("");
    } else if (found ? inside : inside || !begins(line))
      items.at(-1)!.push(line);
    else break;
    lines.shift();
  }
  return {
    start: start === undefined ? undefined : Number(start),
    items: items.map(([first, ...rest]) => {
      const written = rest.filter((l) => l.trim());
      const indent = Math.min(...written.map(indentOf));
      return [first, ...rest.map((l) => l.slice(indent))];
    }),
  };
}

function blocksOf(lines: string[]): ReactNode[] {
  const blocks: ReactNode[] = [];
  const take = (go: (line: string) => boolean) => {
    const taken: string[] = [];
    while (lines.length && go(lines[0])) taken.push(lines.shift()!);
    return taken;
  };
  while (lines.length) {
    const [line, next] = lines;
    const key = blocks.length;
    if (!line.trim()) lines.shift();
    else if (fence.test(line)) {
      lines.shift();
      const code = take((l) => !fence.test(l));
      lines.shift();
      blocks.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (rule.test(line)) {
      lines.shift();
      blocks.push(<hr key={key} />);
    } else if (item.test(line)) {
      const { start, items } = takeList(lines);
      const List = start === undefined ? "ul" : "ol";
      blocks.push(
        <List key={key} start={start}>
          {items.map((inside, i) => (
            <li key={i}>
              <Item lines={inside} />
            </li>
          ))}
        </List>,
      );
    } else if (line.includes("|") && next && divider.test(next)) {
      const [head, under] = lines.splice(0, 2);
      const rows = take((l) => l.includes("|"));
      blocks.push(<Table key={key} head={head} line={under} rows={rows} />);
    } else if (heading.test(line)) {
      lines.shift();
      blocks.push(
        <p key={key}>
          <strong>
            <Inline text={line.replace(heading, "")} />
          </strong>
        </p>,
      );
    } else if (quote.test(line)) {
      const quoted = take((l) => quote.test(l));
      blocks.push(
        <blockquote key={key}>
          {blocksOf(quoted.map((l) => l.replace(quote, "")))}
        </blockquote>,
      );
    } else {
      // At least one line, so that this always ends.
      const text = [lines.shift()!];
      while (
        lines[0]?.trim() &&
        !begins(lines[0]) &&
        !(lines[0].includes("|") && lines[1] && divider.test(lines[1]))
      )
        text.push(lines.shift()!);
      blocks.push(
        <p key={key}>
          <Inline text={text.join("\n")} />
        </p>,
      );
    }
  }
  return blocks;
}

/** Most items are one line of text, which needs no paragraph. */
function Item({ lines }: { lines: string[] }) {
  const at = lines.findIndex((l, i) => i > 0 && (!l.trim() || begins(l)));
  const text = at < 0 ? lines : lines.slice(0, at);
  if (begins(lines[0])) return blocksOf([...lines]);
  return (
    <>
      <Inline text={text.join("\n")} />
      {at > 0 && blocksOf(lines.slice(at))}
    </>
  );
}

/** The Markdown that answers use: paragraphs, lists, tables, headings, quotes and code. */
export function Markdown({ text }: { text: string }) {
  return <div className="markdown">{blocksOf(text.trim().split(/\r?\n/))}</div>;
}
