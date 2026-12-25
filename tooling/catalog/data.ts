import { spacing } from "../../src/primitives/box/box";
import {
  available,
  catalog,
  containers,
  presets,
  type ComponentName,
} from "./index";

const names = Object.keys(catalog) as ComponentName[];

// The catalog as plain data for tools that cannot run TypeScript, such as the Rust engine.
export const catalogData = () => ({
  module: "@lesomnus/nox",
  spacing,
  components: names.map((name) => ({
    name,
    container: containers.includes(name),
    fields: Object.entries(catalog[name]).map(([key, field]) => ({
      name: key,
      ...field,
    })),
  })),
  presets: Object.entries(presets).map(([name, template]) => {
    const parents = names.filter((parent) => available(parent).includes(name));
    return {
      name,
      template: template("{tag}"),
      // Omitted when every container accepts the component.
      ...(parents.length < names.length && { parents }),
    };
  }),
});
