import type { Plugin, PluginOption, ResolvedConfig } from "vite";

/**
 * The plugins of an app, with Tailwind looking for classes in the app. It searches the root of the
 * Vite configuration, which is Studio itself here.
 */
export async function searchingIn(
  root: string,
  plugins: readonly PluginOption[],
): Promise<PluginOption[]> {
  const all = await Promise.all(
    plugins.map(async (given) => {
      const plugin = await given;
      if (Array.isArray(plugin)) return searchingIn(root, plugin);
      if (!plugin || !plugin.name.startsWith("@tailwindcss/vite"))
        return plugin;
      const hook = plugin.configResolved;
      const resolved = typeof hook === "function" ? hook : hook?.handler;
      if (!resolved) return plugin;
      const moved: Plugin = {
        ...plugin,
        configResolved(config) {
          const own: ResolvedConfig = new Proxy(config, {
            get: (all, name) =>
              name === "root" ? root : Reflect.get(all, name),
          });
          return resolved.call(this, own);
        },
      };
      return moved;
    }),
  );
  return all;
}
