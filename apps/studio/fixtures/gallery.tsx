import { useState } from "react";
import {
  AspectRatio,
  Box,
  Button,
  Grid,
  Image,
  Layer,
  LayerItem,
  Stack,
  Text,
} from "@lesomnus/nox";

const photo =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><linearGradient id="a" x2="1" y2="1"><stop stop-color="#7c67bc"/><stop offset="1" stop-color="#362a65"/></linearGradient><rect width="640" height="360" fill="url(#a)"/><circle cx="464" cy="124" r="52" fill="#ffd9a0"/><path d="M0 360 192 168l128 120 88-76 232 148Z" fill="#241c46"/></svg>',
  );

export default function Gallery() {
  const [tags, setTags] = useState([
    "Landscape",
    "Evening",
    "Print ready",
    "Needs credit",
    "Spring campaign",
  ]);
  return (
    <Stack
      width={720}
      maxWidth="100%"
      gap="lg"
      padding="lg"
      radius="xl"
      background="surface"
    >
      <Stack direction="row" align="center" gap="md">
        <Text as="h2" variant="heading" width="fill" truncate>
          Mountains at dusk, first selection for the spring campaign
        </Text>
        <Button type="button" variant="solid">
          Share
        </Button>
      </Stack>
      <Grid
        columns={["1fr", "2fr"]}
        gap="lg"
        below={{ width: 480, columns: 1 }}
      >
        <Stack gap="sm">
          <Text variant="caption">Photographer</Text>
          <Stack direction="row" align="center" gap="sm">
            <Layer width="hug">
              <Image
                alt=""
                src={photo}
                width={40}
                height={40}
                radius="full"
                position="75% 30%"
              />
              <LayerItem
                anchor="bottom-right"
                width={12}
                height={12}
                radius="full"
                background="success"
                border="2px solid var(--ui-section-background)"
                role="img"
                aria-label="Online"
              />
            </Layer>
            <Stack width="fill">
              <Text truncate>Lin Park</Text>
              <Text variant="caption" truncate>
                Seoul
              </Text>
            </Stack>
          </Stack>
          <Text as="p" lines={4}>
            Taken from the northern ridge just after sunset. The wide crop is
            reserved for the campaign page and the square crop for the archive.
          </Text>
        </Stack>
        <Layer radius="lg" overflow="hidden">
          <AspectRatio ratio="16 / 9">
            <Image
              alt="Mountains below a low sun"
              src={photo}
              width="fill"
              height="fill"
            />
          </AspectRatio>
          <LayerItem
            anchor="top-right"
            x={8}
            y={8}
            paddingX="sm"
            paddingY={2}
            radius="full"
            background="surface"
          >
            <Text size="sm">In review</Text>
          </LayerItem>
        </Layer>
      </Grid>
      <Stack direction="row" align="center" wrap rowGap="sm" columnGap="xs">
        {tags.map((tag) => (
          <Box
            key={tag}
            paddingX="sm"
            paddingY={2}
            radius="full"
            background="raised"
          >
            <Text size="sm">{tag}</Text>
          </Box>
        ))}
        <Button
          type="button"
          onClick={() => setTags([...tags, `Tag ${tags.length + 1}`])}
        >
          Add tag
        </Button>
      </Stack>
    </Stack>
  );
}
