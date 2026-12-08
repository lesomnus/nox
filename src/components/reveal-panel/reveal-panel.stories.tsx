import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, RevealPanel } from "@lesomnus/nox";
import { useState } from "react";

const meta = {
  title: "Components/RevealPanel",
  component: RevealPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof RevealPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  args: { open: false },
  render: function Overview(args) {
    const [open, setOpen] = useState(args.open);
    return (
      <div style={{ inlineSize: "min(20rem, 100%)", padding: "1rem" }}>
        <RevealPanel
          open={open}
          content={
            <p style={{ margin: 0, padding: "0.5rem" }}>
              The release includes a redesigned dashboard and faster exports.
            </p>
          }
        >
          <Button
            style={{ width: "100%", borderRadius: "inherit" }}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            Release notes
          </Button>
        </RevealPanel>
        <p style={{ marginBlockStart: "6rem" }}>Release history</p>
      </div>
    );
  },
};
