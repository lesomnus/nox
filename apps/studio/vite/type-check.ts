import { resolve } from "node:path";
import type { StudioClient } from "../src/client/client";

/** A file as a draft has it, and as it was before. */
export type Checked = { path: string; source: string; base: string };
export type TypeProblem = { path: string; line: number; message: string };
/** Nothing if there is no compiler or no type of the app to check with. */
export type CheckTypes = (
  files: Checked[],
) => Promise<TypeProblem[] | undefined>;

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
      const found = await Promise.race([
        check(files.map((f) => ({ ...f, path: pathOf(f.path) }))),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("It took too long.")),
            TOO_LONG,
          );
        }),
      ]);
      if (!found)
        return void (await giveUp("There is no compiler for this app.", true));
      await client.call("check.resolve", {
        check: id,
        errors: found.map(({ path, line, message }) => ({
          document: documents.get(resolve(path))!,
          line,
          message,
        })),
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
