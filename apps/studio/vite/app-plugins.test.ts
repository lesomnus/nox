import { expect, it } from "vitest";
import type { Plugin, ResolvedConfig } from "vite";
import { searchingIn } from "./app-plugins";

it("has Tailwind look for classes in the app instead of in Studio", async () => {
  const seen: string[] = [];
  const plugin = (name: string): Plugin => ({
    name,
    configResolved: ({ root, base }) => void seen.push(name, root, base),
  });
  const plugins = (await searchingIn("/app", [
    [Promise.resolve(plugin("@tailwindcss/vite:scan")), false],
    plugin("other"),
  ])) as [[Plugin, false], Plugin];
  const config = { root: "/studio", base: "/" } as ResolvedConfig;
  for (const { configResolved } of [plugins[0][0], plugins[1]])
    if (typeof configResolved === "function")
      await configResolved.call({} as never, config);
  expect(seen).toEqual([
    ...["@tailwindcss/vite:scan", "/app", "/"],
    ...["other", "/studio", "/"],
  ]);
});
