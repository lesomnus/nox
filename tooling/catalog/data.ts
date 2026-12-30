import { spacing, themeTokens } from "../../src/primitives/tokens";
import { cssColors } from "./colors";
import { sizes } from "./sizes";
import { htmlData, htmlInfo, styled } from "./html";
import {
  domEvents,
  elementAttributes,
  globalAttributes,
  svgAttributes,
} from "./native";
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

/** The elements of HTML that a component names among its children. */
const tagsIn = (name: (typeof componentNames)[number]) => {
  const { accepts } = components[name].slots.children ?? {};
  return Array.isArray(accepts)
    ? accepts.filter((child) => htmlInfo(child))
    : [];
};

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
  sizes,
  colors: cssColors,
  // What code can write on a component besides what the component describes.
  attributes: [...globalAttributes, ...elementAttributes, ...domEvents],
  components: componentNames.map((name) => ({
    name,
    container: containers.includes(name),
    // Any element can be a child, also one the catalog does not know.
    open: components[name].slots.children?.accepts === "any",
    // Otherwise the elements of HTML that can be one.
    ...(tagsIn(name).length && { tags: tagsIn(name) }),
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
    // The rest is for code: elements, values and handlers of the app, and what no editor offers.
    slots: Object.keys(components[name].slots),
    bindings: components[name].bindings,
    events: components[name].events,
    omitted: [
      ...components[name].omitted,
      ...(name === "Icon" ? svgAttributes : []),
    ],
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
