import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const json = async (path: string) =>
  JSON.parse(await readFile(path, "utf8").catch(() => "{}"));

/**
 * The version of Tailwind that an app uses, or undefined if it has none. This is about the app as it
 * is, and the only thing that Studio finds out about Tailwind without being asked to.
 */
export async function tailwindOf(root: string): Promise<number | undefined> {
  const manifest = join(root, "package.json");
  const { dependencies, devDependencies } = await json(manifest);
  const wanted: Record<string, string> = {
    ...dependencies,
    ...devDependencies,
  };
  const names = Object.keys(wanted);
  const configured = ["js", "cjs", "mjs", "ts"].some((e) =>
    existsSync(join(root, `tailwind.config.${e}`)),
  );
  if (
    !configured &&
    !names.some((n) => /^(tailwindcss$|@tailwindcss\/)/.test(n))
  )
    return;
  try {
    const from = createRequire(manifest);
    const { version } = await json(from.resolve("tailwindcss/package.json"));
    if (version) return Number.parseInt(version);
  } catch {
    // It is not installed, or only for the packages that use it.
  }
  const [major] = /\d+/.exec(wanted.tailwindcss ?? "") ?? [];
  if (major) return Number(major);
  // These came with version 4. Plugins such as `@tailwindcss/forms` are older.
  return names.some((n) => /^@tailwindcss\/(vite|postcss|cli|node)$/.test(n))
    ? 4
    : 3;
}

/** Whether a project wants classes to be written. The environment wins over what it says. */
export function wantsTailwind(
  given?: boolean,
  { NOX_STUDIO_TAILWIND: set } = process.env,
) {
  if (set && !/^[01]$/.test(set))
    throw new Error(`NOX_STUDIO_TAILWIND can be 1 or 0, and not “${set}”.`);
  if (given !== undefined && typeof given !== "boolean")
    throw new Error("`tailwind` can be true or false.");
  return set ? set === "1" : given === true;
}

/** What Studio does about the classes of Tailwind, and what it says about that. */
export function aboutTailwind(version: number | undefined, wanted: boolean) {
  if (version === undefined) return { tailwind: false, writes: false };
  const supported = version >= 4;
  const styles = "Studio writes styles, not classes.";
  return {
    tailwind: true,
    writes: wanted && supported,
    ...(wanted &&
      !supported && {
        notice: `Tailwind ${version} is not supported. ${styles}`,
      }),
    ...(!wanted && {
      hint: supported
        ? `This app uses Tailwind. ${styles} Classes are an experimental setting: tailwind: true in nox-studio.config.ts.`
        : `This app uses Tailwind ${version}, which Studio does not support. ${styles}`,
    }),
  };
}
