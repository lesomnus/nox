import type { ComponentType } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import Detail from "../../../apps/studio/fixtures/detail";
import Gallery from "../../../apps/studio/fixtures/gallery";
import Profile from "../../../apps/studio/fixtures/profile";
import SearchList from "../../../apps/studio/fixtures/search-list";
import Settings from "../../../apps/studio/fixtures/settings";

// The same files open in Studio with NOX_SCREEN=apps/studio/fixtures/<name>.tsx.
const meta = {
  title: "Screens/Examples",
  args: { width: 960 },
  argTypes: { width: { control: { type: "range", min: 280, max: 1200 } } },
  parameters: { layout: "fullscreen", fullWidth: true },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const screen = (Screen: ComponentType): Story => ({
  render: ({ width }) => (
    <div data-frame="" style={{ width }}>
      <Screen />
    </div>
  ),
});

export const ProfileCard = screen(Profile);
export const SearchAndList = screen(SearchList);
export const DetailWithForm = screen(Detail);
export const SettingsPage = screen(Settings);
export const GalleryCard = screen(Gallery);
