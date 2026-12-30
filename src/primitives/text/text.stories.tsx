import type { Meta, StoryObj } from "@storybook/react-vite";
import { Stack, Text, themeTokens, type TextProps } from "../../index";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Primitives/Text",
  args: { width: 480 },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;
const variants: NonNullable<TextProps["variant"]>[] = [
  "title",
  "heading",
  "subheading",
  "body",
  "muted",
  "caption",
  "mono",
];
const paragraph =
  "Shared components keep their spacing, typography and keyboard behavior when a screen moves between a wide workspace and a narrow panel.";

export const Variants: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="sm">
        {variants.map((variant) => (
          <Text key={variant} variant={variant}>
            {variant}
          </Text>
        ))}
      </Stack>
    </Frame>
  ),
};

export const Colors: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack direction="row" wrap gap="md">
        {(
          ["text", "value", "muted", "subtle", "success", "danger"] as const
        ).map((color) => (
          <Text key={color} color={color}>
            {color}
          </Text>
        ))}
        <Text color="rebeccapurple">rebeccapurple</Text>
      </Stack>
    </Frame>
  ),
};

export const Overflow: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        <Text truncate data-testid="truncate">
          {paragraph}
        </Text>
        <Text as="p" lines={2} data-testid="clamp">
          {paragraph} {paragraph} {paragraph}
        </Text>
        <Text as="p" wrap="balance">
          {paragraph}
        </Text>
      </Stack>
    </Frame>
  ),
};

/** The names an editor can offer, with the CSS each one resolves to. */
export const Tokens: Story = {
  render: ({ width }) => (
    <Frame width={width}>
      <Stack gap="lg">
        {Object.entries(themeTokens).map(([kind, tokens]) => (
          <Stack key={kind} gap="xs">
            <Text variant="subheading">{kind}</Text>
            {Object.entries(tokens).map(([name, css]) => (
              <Stack key={name} direction="row" gap="md">
                <Text width={96}>{name}</Text>
                <Text
                  variant="mono"
                  size="sm"
                  color="muted"
                  width="fill"
                  truncate
                >
                  {css}
                </Text>
              </Stack>
            ))}
          </Stack>
        ))}
      </Stack>
    </Frame>
  ),
};
