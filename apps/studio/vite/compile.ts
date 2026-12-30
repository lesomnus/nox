import * as vite from "vite";

/** Vite 8 replaced esbuild. */
const { transformWithOxc: withOxc } = vite as unknown as {
  transformWithOxc?: (
    code: string,
    file: string,
    options: { jsx: { runtime: "automatic" } },
  ) => Promise<{ code: string }>;
};
/** The JavaScript of a TypeScript file. */
export const compile = (
  code: string,
  file: string,
): Promise<{ code: string }> =>
  withOxc
    ? withOxc(code, file, { jsx: { runtime: "automatic" } })
    : vite.transformWithEsbuild(code, file, { jsx: "automatic" });
