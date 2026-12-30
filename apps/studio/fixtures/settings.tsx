import { useState } from "react";
import {
  Box,
  Button,
  DatePicker,
  Divider,
  FormField,
  Grid,
  Section,
  SectionGroup,
  SectionHeading,
  SectionLayout,
  Stack,
  Switch,
  Text,
  ValueMenu,
} from "@lesomnus/nox";

const themes = ["System", "Light", "Dark"].map((value) => ({
  value,
  label: value,
}));
const languages = ["English", "한국어", "日本語"].map((value) => ({
  value,
  label: value,
}));

export default function Settings() {
  const [mentions, setMentions] = useState(true);
  const [digest, setDigest] = useState(false);
  const [theme, setTheme] = useState("System");
  const [language, setLanguage] = useState("English");
  const [until, setUntil] = useState<string | null>(null);
  function resetSettings() {
    setMentions(true);
    setDigest(false);
    setTheme("System");
    setLanguage("English");
    setUntil(null);
  }
  return (
    <Box
      width={640}
      maxWidth="100%"
      paddingX="lg"
      paddingY="xl"
      background="canvas"
    >
      <SectionLayout>
        <Stack
          direction="row"
          align="end"
          gap="md"
          below={{ width: 360, direction: "column", align: "start", gap: "sm" }}
        >
          <Stack width="fill" gap="xs">
            <Text as="h1" variant="title">
              Settings
            </Text>
            <Text variant="muted">Changes apply to this workspace only.</Text>
          </Stack>
          <Button type="button" variant="outline" onClick={resetSettings}>
            Reset
          </Button>
        </Stack>
        <SectionGroup>
          <Section aria-labelledby="settings-notifications">
            <SectionHeading
              title="Notifications"
              titleId="settings-notifications"
            />
            <Stack gap="md">
              <Stack direction="row" align="center" gap="lg">
                <Stack width="fill" gap={2}>
                  <Text>Mentions</Text>
                  <Text variant="caption">
                    Notify me when someone mentions me in a review.
                  </Text>
                </Stack>
                <Switch
                  label="Mentions"
                  checked={mentions}
                  onChange={setMentions}
                />
              </Stack>
              <Divider decorative />
              <Stack direction="row" align="center" gap="lg">
                <Stack width="fill" gap={2}>
                  <Text>Weekly digest</Text>
                  <Text variant="caption">
                    One summary of finished work every Monday.
                  </Text>
                </Stack>
                <Switch
                  label="Weekly digest"
                  checked={digest}
                  onChange={setDigest}
                />
              </Stack>
            </Stack>
          </Section>
          <Section aria-labelledby="settings-availability">
            <SectionHeading
              title="Appearance and availability"
              titleId="settings-availability"
            />
            <Grid columns={2} below={{ width: 420, columns: 1 }} gap="sm">
              <FormField label="Theme">
                <ValueMenu
                  label="Theme"
                  value={theme}
                  options={themes}
                  choose={setTheme}
                />
              </FormField>
              <FormField label="Language">
                <ValueMenu
                  label="Language"
                  value={language}
                  options={languages}
                  choose={setLanguage}
                />
              </FormField>
            </Grid>
            <Stack
              direction="row"
              align="center"
              gap="lg"
              below={{
                width: 340,
                direction: "column",
                align: "start",
                gap: "sm",
              }}
            >
              <Text width="fill">Away until</Text>
              <DatePicker
                label="Away until"
                placeholder="Not away"
                clearable
                value={until}
                onChange={setUntil}
              />
            </Stack>
          </Section>
        </SectionGroup>
      </SectionLayout>
    </Box>
  );
}
