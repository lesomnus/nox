import { useState } from "react";
import { Button, Divider, Spacer, Stack, Text } from "@lesomnus/nox";

export default function Profile() {
  const [following, setFollowing] = useState(false);
  const name = "Lin Park";
  return (
    <Stack
      width={420}
      maxWidth="100%"
      gap={16}
      padding={24}
      radius={20}
      background="#232427"
      border="1px solid #36373b"
    >
      <Stack direction="row" align="center" gap={12}>
        <svg width="52" height="52" viewBox="0 0 52 52" aria-label="Profile">
          <circle cx="26" cy="26" r="26" fill="#c1b0fa" />
          <path
            fill="#35275e"
            d="M8 44a22 22 0 0136 0 26 26 0 01-36 0M14 23a12 12 0 1124 0v6H14z"
          />
          <path fill="#ffcfab" d="M17 24q8 0 13-7l5 6v4a9 9 0 01-18 0z" />
          <path stroke="#35275e" strokeWidth="2" d="M23 25v3m7-3v3" />
        </svg>
        <Stack gap={2}>
          <Text as="h2" variant="heading">
            {name}
          </Text>
          <Text variant="muted">@linpark</Text>
        </Stack>
        <Spacer />
        <Button
          type="button"
          variant="solid"
          onClick={() => setFollowing(!following)}
        >
          {following ? "Following" : "Follow"}
        </Button>
      </Stack>
      <Text as="p">
        Product designer working on typography, interaction and tools for
        creative teams.
      </Text>
      <Divider decorative />
      <Stack direction="row" align="center" gap={8}>
        <Text as="strong">24</Text>
        <Text variant="muted">Projects</Text>
        <Spacer />
        <Text as="strong">1,280</Text>
        <Text variant="muted">Followers</Text>
      </Stack>
    </Stack>
  );
}
