import { Fragment, type ReactNode } from "react";

const inline = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/;
/** Code, bold and italics. Everything else stays text, so nothing in it can act. */
export function Inline({ text }: { text: string }) {
  return text.split(inline).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
    if (part.startsWith("`"))
      return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <em key={index}>{part.slice(1, -1)}</em>;
  });
}

const item = /^\s*(?:[-*]|\d+[.)])\s+/;
/** The Markdown that short answers use: paragraphs, lists, headings and code blocks. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.trim().split("\n");
  const take = (go: (line: string) => boolean) => {
    const taken: string[] = [];
    while (lines.length && go(lines[0])) taken.push(lines.shift()!);
    return taken;
  };
  while (lines.length) {
    const [line] = lines;
    const key = blocks.length;
    if (!line.trim()) lines.shift();
    else if (line.startsWith("```")) {
      lines.shift();
      const code = take((l) => !l.startsWith("```"));
      lines.shift();
      blocks.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (item.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={key}>
          {take((l) => item.test(l)).map((l, i) => (
            <li key={i}>
              <Inline text={l.replace(item, "")} />
            </li>
          ))}
        </List>,
      );
    } else if (/^#{1,6}\s/.test(line)) {
      lines.shift();
      blocks.push(
        <p key={key}>
          <strong>
            <Inline text={line.replace(/^#+\s+/, "")} />
          </strong>
        </p>,
      );
    } else {
      // At least one line, so that this always ends.
      const first = lines.shift()!;
      const rest = take(
        (l) => !!l.trim() && !l.startsWith("```") && !item.test(l),
      );
      blocks.push(
        <p key={key}>
          <Inline text={[first, ...rest].join("\n")} />
        </p>,
      );
    }
  }
  return <div className="markdown">{blocks}</div>;
}
