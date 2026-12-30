// The names that a property of a component can have.

const words = new Set(
  (
    "arguments as async await break case catch class const continue debugger default delete do else " +
    "enum eval export extends false finally for function if implements import in instanceof " +
    "interface let new null package private protected public return static super switch " +
    "this throw true try typeof undefined var void while with yield"
  ).split(" "),
);
/** What others call it. */
const usual: Record<string, string> = {
  children: "content",
  class: "look",
  className: "look",
  for: "htmlFor",
  key: "itemKey",
  ref: "elementRef",
  style: "look",
};
const isPlain = (name: string) => /^[a-z][A-Za-z0-9]*$/.test(name);
export const isFree = (name: string) =>
  isPlain(name) && !words.has(name) && !Object.hasOwn(usual, name);

/** A name like this one that a property can have, or nothing if none of it is left. */
export function betterName(name: string) {
  if (Object.hasOwn(usual, name)) return usual[name];
  const [first = "", ...rest] = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined =
    first + rest.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  const own = joined
    .replace(/^[0-9]+/, "")
    .replace(/^[A-Z]+(?![a-z])|^[A-Z]/, (start) => start.toLowerCase());
  if (!own) return;
  return isFree(own) ? own : (usual[own] ?? `${own}Value`);
}
export const suggestion = (name: string | undefined) =>
  name ? ` Choose another name, such as ${name}.` : " Choose another name.";

/** Why no property of a component can have a name, or nothing. */
export function problemWith(name: string) {
  if (isFree(name)) return;
  const why = ["key", "ref"].includes(name)
    ? `React keeps the name ${name} for itself.`
    : name === "children"
      ? "The name children is for what is inside of the component."
      : ["className", "style"].includes(name)
        ? `The name ${name} is for how an element looks, which React and Studio count on.`
        : isPlain(name)
          ? `${name} is a word of the language.`
          : !/^[A-Za-z0-9]*$/.test(name)
            ? "A name has only letters from A to Z and digits."
            : /^[A-Z]/.test(name)
              ? "A name with a capital letter in front is one of a component."
              : "A name starts with a letter.";
  return why + suggestion(betterName(name));
}
