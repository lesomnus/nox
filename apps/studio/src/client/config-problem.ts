/** Why `nox-studio.config.ts` does not count as it is now. */
export type ConfigProblem = {
  file: string;
  /** Where, if that is known. */
  line?: number;
  message: string;
  /** Only what the message is about does not count. */
  partly?: true;
};
export const placeIn = ({ file, line }: ConfigProblem) =>
  line ? `${file}, line ${line}` : file;
/** What Studio does meanwhile. */
export const whatCounts = ({ partly }: ConfigProblem) =>
  partly
    ? "Studio uses everything else in the file."
    : "Studio goes on with the last settings that worked.";
