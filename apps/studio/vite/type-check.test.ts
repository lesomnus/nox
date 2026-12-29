import { expect, it } from "vitest";
import { removedClasses } from "./type-check";

const css = ".card { gap: 4px }\n.card-title, .note:hover { color: red }\n";
const code = `import styles from "./card.module.css";
// styles.card was here
export const Card = () => (
  <div className={styles.card}>
    <h2 className={styles["card-title"]}>{styles.other}</h2>
  </div>
);
`;
const draft = (now: string, source = code) => [
  { path: "/app/src/card.module.css", base: css, source: now },
  { path: "/app/src/card.tsx", base: code, source },
];

it("names a class that code of the draft still uses", () => {
  expect(removedClasses(draft(".note { color: red }"))).toEqual([
    {
      path: "/app/src/card.tsx",
      line: 4,
      message:
        "styles.card is used, but the draft removed .card from card.module.css.",
    },
    {
      path: "/app/src/card.tsx",
      line: 5,
      message:
        'styles["card-title"] is used, but the draft removed .card-title from card.module.css.',
    },
  ]);
});

it("says nothing about what is still there, was never there or is not used", () => {
  expect(removedClasses(draft(css.replace("4px", "8px")))).toEqual([]);
  expect(removedClasses(draft(css.replace(/.note:hover/, ".b")))).toEqual([]);
  const plain = code.replace(/styles\.card\b(?! was)/, '"x"');
  expect(removedClasses(draft(".card-title, .note { gap: 0 }", plain))).toEqual(
    [],
  );
  const [sheet, file] = draft("");
  expect(
    removedClasses([{ ...sheet, path: "/app/src/other.module.css" }, file]),
  ).toEqual([]);
});
