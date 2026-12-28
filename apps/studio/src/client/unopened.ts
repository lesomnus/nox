/** Why a file could not be opened. `code` is one of the edit server, or `not_a_screen`. */
export type Unopened = {
  path: string;
  code: string;
  message: string;
  /** The name that the file has now, if it was only renamed. */
  renamed?: string;
};

/** The codes that say nothing about the file. The edit server cannot be reached then. */
const AWAY = new Set(["unavailable", "session_invalid", "closed"]);
export const isAway = (code: unknown) => AWAY.has(String(code));

/** What to tell somebody whose file did not open, although they did not ask for it just now. */
export function aboutUnopened({ path, code, message, renamed }: Unopened) {
  const name = path.split("/").at(-1)!;
  if (renamed) {
    const now = renamed.split("/").at(-1)!;
    return {
      title: now === name ? `${name} was moved` : `${name} has another name`,
      text:
        now === name
          ? `It is ${renamed} now.`
          : `It is called ${now} now, and is open here.`,
    };
  }
  if (code === "document_missing")
    return {
      title: `${name} is no longer there`,
      text: "It was deleted, moved, or belongs to another branch.",
    };
  return { title: `${name} was not opened`, text: message };
}
