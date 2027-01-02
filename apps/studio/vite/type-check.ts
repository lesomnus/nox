import { basename, dirname, relative, resolve, sep } from "node:path";
import type { StudioClient } from "../src/client/client";
import {
  classesIn,
  classesOfSheet,
  isModule,
  sheetImports,
} from "../src/source/sheet-names";

/** A file as a draft has it, and as it was before. */
export type Checked = { path: string; source: string; base: string };
export type TypeProblem = { path: string; line: number; message: string };
/** Nothing if there is no compiler or no type of the app to check with. */
export type CheckTypes = (
  files: Checked[],
) => Promise<TypeProblem[] | undefined>;

/** The code without its comments, with every line where it was. */
const withoutComments = (code: string) =>
  code.replace(
    /(["'])(?:\\.|(?!\1)[^\\\n])*\1|\/\*[^]*?\*\/|\/\/.*/g,
    (found, quote?: string) => (quote ? found : found.replace(/[^\n]/g, " ")),
  );
/**
 * Where code of a draft still names a class that the draft took out of its CSS Module. To the
 * compiler every name is right there.
 */
export function removedClasses(files: readonly Checked[]): TypeProblem[] {
  const removed = new Map(
    files
      .filter(({ path }) => isModule(path))
      .map(({ path, source, base }) => {
        const now = new Set(classesOfSheet(source));
        const gone = classesOfSheet(base).filter((name) => !now.has(name));
        return [resolve(path), new Set(gone)] as const;
      }),
  );
  if (![...removed.values()].some((names) => names.size)) return [];
  return files
    .filter(({ path }) => /\.[jt]sx?$/.test(path))
    .flatMap(({ path, source }) => {
      const lines = withoutComments(source).split("\n");
      return sheetImports(source).flatMap(([name, module]) => {
        const sheet = resolve(dirname(path), module);
        const gone = removed.get(sheet);
        if (!gone?.size) return [];
        return lines.flatMap((text, i) =>
          classesIn(text, name)
            .filter((used) => gone.has(used))
            .map((used) => ({
              path,
              line: i + 1,
              message: `${/^[\w$]+$/.test(used) ? `${name}.${used}` : `${name}["${used}"]`} is used, but the draft removed .${used} from ${basename(sheet)}.`,
            })),
        );
      });
    });
}

const TOO_LONG = 30_000;
/** A person who drags something makes a version with every move. */
const PAUSE = 300;

/**
 * Answers the edit server when it asks whether the types of a draft are right. Returns a function
 * that stops it.
 */
export function followChecks(
  client: StudioClient,
  workspace: string,
  check?: CheckTypes,
) {
  const answer = async (id: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // There is nothing to check with, which is no failure.
    const giveUp = (problem: string, unavailable: boolean) =>
      client
        .call("check.resolve", { check: id, problem, unavailable })
        // Whoever asked may have stopped waiting.
        .catch(() => {});
    try {
      if (!check)
        return void (await giveUp("The types of this app are not read.", true));
      const { files } = await client.call("check.files", { check: id });
      const pathOf = (path: string) => resolve(workspace, path);
      const documents = new Map(files.map((f) => [pathOf(f.path), f.document]));
      const drafts = files.map((f) => ({ ...f, path: pathOf(f.path) }));
      const classes = removedClasses(drafts);
      const found = await Promise.race([
        check(drafts),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("It took too long.")),
            TOO_LONG,
          );
        }),
      ]);
      if (!found && !classes.length)
        return void (await giveUp("There is no compiler for this app.", true));
      await client.call("check.resolve", {
        check: id,
        errors: [...(found ?? []), ...classes].map(
          ({ path, line, message }) => {
            const document = documents.get(resolve(path));
            // A file that imports one of the draft. The server may not have it open.
            const where = document
              ? { document }
              : { path: relative(workspace, path).split(sep).join("/") };
            return { ...where, line, message };
          },
        ),
      });
    } catch (e) {
      await giveUp((e as Error).message, false);
    } finally {
      clearTimeout(timer);
    }
  };
  // One at a time. What was replaced meanwhile has no files any more when its turn comes.
  let last = Promise.resolve();
  const enqueue = (id: string) => void (last = last.then(() => answer(id)));
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const stop = client.listen((message) => {
    if (message.type !== "event" || message.event !== "check.requested") return;
    const { check: id, task } = message.data;
    if (!task || !check) return enqueue(id);
    clearTimeout(waiting.get(task));
    const start = () => {
      waiting.delete(task);
      enqueue(id);
    };
    waiting.set(task, setTimeout(start, PAUSE));
  });
  return () => {
    stop();
    for (const timer of waiting.values()) clearTimeout(timer);
  };
}
