/** Everything in a text that Tailwind could take for a class. */
export const wordsOf = (text: string) =>
  new Set(
    text
      .split(/[\s"'`]+/)
      .filter((word) => /^[!@*a-z[-]/i.test(word) && !/[={(]$/.test(word)),
  );
/** The words that a text has and the one before did not. */
export function newWords(before: string, now: string) {
  const old = wordsOf(before);
  return [...wordsOf(now)].filter((word) => !old.has(word));
}
