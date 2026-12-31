import type { Preview } from "@storybook/react-vite";
import { useLayoutEffect } from "react";
import { UIProvider } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";
import "./preview.css";
const preview: Preview = {
  // The same pictures on every machine, also without a graphics card.
  initialGlobals: { theme: "dark", effects: "full" },
  globalTypes: {
    theme: {
      toolbar: {
        icon: "circlehollow",
        items: ["dark", "light"],
        dynamicTitle: true,
      },
    },
    effects: {
      toolbar: {
        icon: "lightning",
        items: ["full", "auto", "reduced", "off"],
        dynamicTitle: true,
      },
    },
  },
  parameters: { layout: "centered" },
  decorators: [
    function Theme(Story, context) {
      useLayoutEffect(() => {
        document.documentElement.dataset.uiTheme = context.globals.theme;
      }, [context.globals.theme]);
      return (
        <div
          className="ui-showcase"
          style={context.parameters.fullWidth ? { width: "100%" } : undefined}
        >
          <UIProvider effects={context.globals.effects}>
            <Story />
          </UIProvider>
        </div>
      );
    },
  ],
};
export default preview;
