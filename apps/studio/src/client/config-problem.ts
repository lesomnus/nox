/** Why `nox-studio.config.ts` does not count as it is now. */
export type ConfigProblem = {
  file: string;
  /** Where, if that is known. */
  line?: number;
  message: string;
};
export const placeIn = ({ file, line }: ConfigProblem) =>
  line ? `${file}, line ${line}` : file;
