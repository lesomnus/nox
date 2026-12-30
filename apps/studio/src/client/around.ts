/** What the entry of the app has around it and a screen in Studio does not get. */
export type Around = {
  /** The entry, from the root of the project. */
  file: string;
  styles: string[];
  wrappers: string[];
};
/** A setup for it, before and after it is written. */
export type SetupAnswer = {
  /** The module, and what is in it. */
  file: string;
  code: string;
  /** It was there already, and stays as it is. */
  kept?: boolean;
  /** What happens to the configuration. `why` is there if a person has to write the line. */
  config: { file: string; code: string; why?: string };
  done: boolean;
};
