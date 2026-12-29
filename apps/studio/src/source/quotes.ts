// Apart from what needs the parser of TypeScript, which the page of Studio does without.
const count = (text: string, quote: string) => text.split(quote).length - 1;
/** The quotes that Prettier picks: the usual ones, unless the others need fewer escapes. */
export const quoteFor = (text: string, usual: string) => {
  const other = usual === '"' ? "'" : '"';
  return count(text, usual) > count(text, other) ? other : usual;
};
