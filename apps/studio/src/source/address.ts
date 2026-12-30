/** What a CSS value loads something with, or runs. */
const loaders = [
  "url(",
  "image(",
  "image-set(",
  "src(",
  "@import",
  "expression(",
  "-moz-binding",
];
/** What a person reads and no browser looks into. */
const isWords = (name: string) =>
  /^(?:title|alt|label|name|value|defaultValue|(?:aria|data)-.*)$/.test(name);
const unescaped = (css: string) =>
  css.replace(
    /\\(?:([\da-f]{1,6})[ \t\n\f\r]?|([\s\S]))/gi,
    (_, code: string | undefined, other: string) =>
      code === undefined
        ? other
        : parseInt(code, 16) <= 0x10ffff
          ? String.fromCodePoint(parseInt(code, 16))
          : "",
  );
/** Whether a value of CSS, or a class that has one in it, can name a file. */
const loads = (text: string) => {
  const css = unescaped(text).toLowerCase();
  return loaders.some((word) => css.includes(word));
};

/** Where an address leads, as a browser reads it. */
function reachOf(text: string): "own" | "site" | "data" | "contact" | "other" {
  const url = text
    .replace(/^[\0- ]+/, "")
    .replace(/[\t\n\r]/g, "")
    .replaceAll("\\", "/");
  const [, scheme] = /^([a-z][a-z\d+.-]*):/i.exec(url) ?? [];
  switch (scheme?.toLowerCase()) {
    case undefined:
      return url.startsWith("//") ? "site" : "own";
    case "http":
    case "https":
      return "site";
    case "data":
      return "data";
    case "mailto":
    case "tel":
    case "sms":
      return "contact";
  }
  return "other";
}

/**
 * Why a fixed value of a property cannot come from anywhere, whatever the element. Nothing that is
 * pasted loads a file from another computer or runs, so nobody has to agree to it as to code. A
 * link can lead anywhere, because only a person follows it.
 */
export function addressProblem(name: string, value: unknown) {
  if (typeof value !== "string") return;
  if (/^(?:src|poster|(?:form)?action)$/i.test(name)) {
    const reach = reachOf(value);
    if (reach === "own" || reach === "data") return;
    return reach === "site"
      ? "points to another site"
      : "is an address that Studio does not know";
  }
  if (/srcset$/i.test(name)) return "names files";
  if (/href$/i.test(name))
    return ["own", "site", "contact"].includes(reachOf(value))
      ? undefined
      : "is an address that Studio does not know";
  if (!isWords(name) && loads(value)) return "loads a file from an address";
}
