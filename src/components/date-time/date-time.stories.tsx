import type { Meta, StoryObj } from "@storybook/react-vite";
import { DateTime, UIProvider } from "@lesomnus/nox";
import { useEffect, useState } from "react";
const meta = {
  title: "Components/DateTime",
  component: DateTime,
  tags: ["autodocs"],
  args: { value: "2026-10-20T02:38:19Z" },
} satisfies Meta<typeof DateTime>;
export default meta;
type Story = StoryObj<typeof meta>;
export const LocalOffset: Story = {};
export const Winter: Story = { args: { value: "2026-01-20T02:38:19Z" } };
export const Missing: Story = {
  args: { value: undefined },
  parameters: {
    docs: {
      description: {
        story:
          "Missing dates show a dot in every numeric position, preserving the timestamp layout.",
      },
    },
  },
};
export const Invalid: Story = {
  args: { value: "invalid" },
  parameters: {
    docs: {
      description: {
        story:
          "Invalid dates show x in every numeric position, preserving the timestamp layout.",
      },
    },
  },
};
function LiveDate(args: React.ComponentProps<typeof DateTime>) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <DateTime {...args} value={now} />;
}
export const Sliding: Story = {
  args: { motion: "slide", direction: "down" },
  render: (args) => <LiveDate {...args} />,
};
export const Flipping: Story = {
  args: { motion: "flip" },
  render: (args) => <LiveDate {...args} />,
};
export const DateOnly: Story = { args: { showTime: false } };
/** The zone of the app, wherever the browser is. */
export const TimeZone: Story = {
  render: (args) => (
    <UIProvider timeZone="Asia/Seoul">
      <div style={{ display: "grid", gap: 8 }}>
        <DateTime {...args} />
        <DateTime {...args} timeZone="America/New_York" />
      </div>
    </UIProvider>
  ),
};
/** As the language writes a date, in place of the ISO form. */
export const Localized: Story = {
  args: { format: { dateStyle: "medium", timeStyle: "short" } },
  render: (args) => (
    <UIProvider timeZone="Asia/Seoul" locale="ko">
      <div style={{ display: "grid", gap: 8 }}>
        <DateTime {...args} />
        <DateTime {...args} locale="en-GB" />
        <DateTime {...args} value={null} />
      </div>
    </UIProvider>
  ),
};
