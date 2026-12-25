import { spacing, themeTokens } from "../../src/primitives/tokens";
import {
  available,
  componentNames,
  components,
  containers,
  holdsText,
  palette,
} from "./index";

// The catalog as plain data for tools that cannot run TypeScript, such as the Rust engine.
export const catalogData = () => ({
  module: "@lesomnus/nox",
  spacing,
  tokens: Object.fromEntries(
    Object.entries(themeTokens).map(([kind, values]) => [
      kind,
      Object.keys(values),
    ]),
  ),
  components: componentNames.map((name) => ({
    name,
    container: containers.includes(name),
    // A single literal between the tags can be edited as the `content` property.
    text: holdsText(name),
    fields: Object.entries(components[name].props).map(([key, field]) => ({
      name: key,
      ...field,
    })),
  })),
  // Layout presets are inserted by their palette id and components by their name.
  presets: palette.map(({ id, component, snippet, starter }) => {
    const parents = componentNames.filter((parent) =>
      available(parent).includes(component),
    );
    const own = id === components[component].id;
    return {
      name: own ? component : id,
      ...(!own && { component }),
      template: snippet("{tag}"),
      ...(starter && { starter }),
      // Omitted when every component accepts it.
      ...(parents.length < componentNames.length && { parents }),
    };
  }),
});
