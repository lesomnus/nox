import { CodePanel } from "../code/code-panel";
import { Glyph } from "../icons";
import { Inspector } from "../inspector/inspector";
import { Layers } from "../layers/layers";
import { Palette } from "../palette/palette";
import { registerPanel } from "./registry";

registerPanel({
  id: "layers",
  title: "Layers",
  slot: "left",
  order: 0,
  component: Layers,
});
registerPanel({
  id: "components",
  title: "Components",
  slot: "left",
  order: 10,
  component: Palette,
});
registerPanel({
  id: "design",
  title: "Properties",
  slot: "right",
  order: 0,
  component: Inspector,
});
registerPanel({
  id: "code",
  title: "Code",
  slot: "bottom",
  order: 0,
  icon: <Glyph name="code" size={14} />,
  component: CodePanel,
});
// Register an assistant with slot "aside" and a task history with slot "bottom".
