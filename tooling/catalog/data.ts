import { spacing, themeTokens } from "../../src/primitives/tokens";
import { cssColors } from "./colors";
import { htmlData, styled } from "./html";
import {
  available,
  catalogVersion,
  componentNames,
  components,
  containers,
  fieldsOf,
  holdsText,
  palette,
} from "./index";

// The catalog as plain data for tools that cannot run TypeScript, such as the Rust engine.
export const catalogData = () => ({
  version: catalogVersion,
  module: "@lesomnus/nox",
  spacing,
  tokens: Object.fromEntries(
    Object.entries(themeTokens).map(([kind, values]) => [
      kind,
      Object.keys(values),
    ]),
  ),
  colors: cssColors,
  components: componentNames.map((name) => ({
    name,
    container: containers.includes(name),
    // Any element can be a child, also one the catalog does not know.
    open: components[name].slots.children?.accepts === "any",
    // A single literal between the tags can be edited as the `content` property.
    text: holdsText(name),
    ...(components[name].parents && { parents: components[name].parents }),
    ...(components[name].interactive && { interactive: true }),
    ...(components[name].controls && { controls: true }),
    // It takes the `className` and the `style` of HTML, before the name of the layer.
    ...(components[name].props.style && { styled: true }),
    fields: Object.entries(fieldsOf(components[name])).flatMap(
      ([key, field]) =>
        Object.hasOwn(styled, key) ? [] : [{ name: key, ...field }],
    ),
  })),
  html: htmlData(),
  // Layout presets are inserted by their palette id and components by their name.
  presets: palette.map(({ id, component, snippet, starter }) => {
    const parents = componentNames.filter((parent) =>
      available(parent).includes(component),
    );
    const own = id === components[component].id;
    return {
      id,
      name: own ? component : id,
      ...(!own && { component }),
      template: snippet("{tag}"),
      ...(starter && { starter }),
      // Omitted when every component accepts it.
      ...(parents.length < componentNames.length && { parents }),
      // Components outside the catalog cannot hold it either.
      ...(components[component].parents && { bound: true }),
    };
  }),
});
