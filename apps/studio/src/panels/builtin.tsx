import { AssistantIcon } from "../agent/banner";
import { ChatPanel } from "../agent/chat-panel";
import { HistoryPanel } from "../history/history-panel";
import { CodePanel } from "../code/code-panel";
import { IssuesPanel } from "../code/issues-panel";
import { Glyph } from "../icons";
import { Inspector } from "../inspector/inspector";
import { ScreensAndLayers } from "../layers/pages";
import { Palette } from "../palette/palette";
import { IssueCount, IssueWord } from "../toolbar/issue-count";
import { registerPanel } from "./registry";

registerPanel({
  id: "layers",
  title: "Layers",
  slot: "left",
  order: 0,
  component: ScreensAndLayers,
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
  perScreen: true,
});
registerPanel({
  id: "code",
  title: "Code",
  slot: "bottom",
  order: 0,
  icon: <Glyph name="code" size={14} />,
  component: CodePanel,
  perScreen: true,
});
registerPanel({
  id: "issues",
  title: "Issues",
  slot: "bottom",
  order: 10,
  word: <IssueWord />,
  icon: <IssueCount />,
  component: IssuesPanel,
  perScreen: true,
});
registerPanel({
  id: "history",
  title: "History",
  slot: "bottom",
  order: 20,
  icon: <Glyph name="history" size={14} />,
  component: HistoryPanel,
});
registerPanel({
  id: "assistant",
  title: "Assistant",
  slot: "aside",
  order: 0,
  icon: <AssistantIcon />,
  component: ChatPanel,
});
