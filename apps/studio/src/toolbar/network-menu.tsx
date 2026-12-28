import { ActionMenu } from "@lesomnus/nox";
import { openNetwork, type NetworkMode } from "../client/network";
import { Glyph } from "../icons";
import { useApp } from "../state/app";
import { askNetwork } from "../state/network";

const MODES: [NetworkMode, string][] = [
  ["open", "Open to every address"],
  ["same-origin", "Only this app"],
  ["listed", "Listed hosts"],
];
const SHORT: Record<NetworkMode, string> = {
  open: "open",
  "same-origin": "only this app",
  listed: "listed hosts",
};

/** Where the code of the screens may go, and the way to change that for the whole project. */
export function NetworkMenu() {
  const { network = openNetwork, listedHosts = [] } = useApp();
  const { mode } = network;
  const count = listedHosts.length;
  return (
    <ActionMenu
      label={`Network of the screen: ${SHORT[mode]}`}
      placement="above"
      triggerClassName="network-menu"
      triggerContent={
        <>
          {mode !== "open" && <Glyph name="lock" size={12} />}
          Network: {SHORT[mode]}
        </>
      }
      groups={[
        {
          label: "Network of the screen",
          items: MODES.map(([value, label]) => ({
            label:
              value === "listed" ? `${label} (${count || "none yet"})` : label,
            checked: value === mode,
            run: () => {
              if (value !== mode) askNetwork({ mode: value });
            },
          })),
        },
      ]}
    />
  );
}
