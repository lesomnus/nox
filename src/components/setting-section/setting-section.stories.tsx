import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Avatar,
  Button,
  CheckboxField,
  FormField,
  SettingSection,
  Stack,
  SwitchField,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/SettingSection",
  args: { width: 900 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** The sections of a page in a Stack with `gap="2xl"`. */
export const Default: Story = {
  render: function Default({ width }) {
    const [news, setNews] = useState(true);
    return (
      <Frame width={width}>
        <Stack gap="2xl">
          <SettingSection
            title="Profile"
            description="Everybody in the workspace sees this."
          >
            <Stack direction="row" gap="sm">
              <Avatar name="Mina Park" />
              <Button variant="outline">Change picture</Button>
            </Stack>
            <FormField label="Name">
              <input defaultValue="Mina Park" />
            </FormField>
          </SettingSection>
          <SettingSection
            title="Contact"
            description="How we reach you, and what we may write to you about."
          >
            <FormField label="Email" hint="Used to sign in.">
              <input type="email" defaultValue="mina@example.com" />
            </FormField>
            <SwitchField
              label="Product news"
              description="About once a month."
              checked={news}
              onChange={setNews}
            />
          </SettingSection>
        </Stack>
      </Frame>
    );
  },
};

/** Without a description, with a long title, and with a level of its own. */
export const Parts: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="2xl">
        <SettingSection title="Notifications" titleAs="h3">
          <CheckboxField label="Mentions" defaultChecked />
        </SettingSection>
        <SettingSection
          title="Averyveryverylongtitlewithoutanyspacesthatdoesnotfit"
          description="averyveryverylongidentifierwithoutanyspaces_0123456789"
          collapseAt={480}
        >
          <CheckboxField label="Replies" />
        </SettingSection>
      </Stack>
    </Frame>
  ),
};
