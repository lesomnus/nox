import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  ConfirmButton,
  DangerZone,
  DangerZoneRow,
} from "@lesomnus/nox";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/DangerZone",
  args: { width: 640 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
  parameters: { fullWidth: true },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

/** The second press on a ConfirmButton acts. A Dialog can ask as well. */
export const Default: Story = {
  render: function Default({ width }) {
    const [archived, setArchived] = useState(false);
    return (
      <Frame width={width}>
        <DangerZone
          title="Danger zone"
          description="These actions concern everybody in the workspace."
        >
          <DangerZoneRow
            label="Archive this workspace"
            description={
              archived
                ? "It is archived."
                : "Nobody can change it until you restore it."
            }
            action={
              <ConfirmButton
                type="button"
                variant="outline"
                confirmationLabel="Confirm: archive"
                onConfirm={() => setArchived(true)}
              >
                Archive
              </ConfirmButton>
            }
          />
          <DangerZoneRow
            label="Delete this workspace"
            description="Its projects, files and comments are deleted with it. This cannot be undone."
            action={
              <Button type="button" variant="outline" aria-haspopup="dialog">
                Delete workspace…
              </Button>
            }
          />
        </DangerZone>
      </Frame>
    );
  },
};

export const OneAction: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <DangerZone title="Delete account" titleAs="h3">
        <DangerZoneRow
          label="Everything in it is deleted as well."
          action={
            <Button type="button" variant="outline">
              Delete account
            </Button>
          }
        />
      </DangerZone>
    </Frame>
  ),
};
