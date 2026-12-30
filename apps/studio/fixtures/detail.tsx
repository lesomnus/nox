import { useState } from "react";
import {
  Box,
  Button,
  DetailPage,
  Divider,
  FormField,
  Grid,
  Icon,
  PageToolbar,
  Section,
  SectionGroup,
  SectionHeading,
  Stack,
  Text,
} from "@lesomnus/nox";

const saved = {
  name: "Lin Park",
  locale: "en-US",
  bio: "Product designer working on typography and interaction.",
};
const activity = [
  {
    id: 1,
    text: "Published the spring typography review",
    when: "2 hours ago",
  },
  { id: 2, text: "Joined the Atlas project", when: "Yesterday" },
  { id: 3, text: "Updated the profile photo", when: "Dec 18" },
];

export default function Detail() {
  const [profile, setProfile] = useState(saved);
  const [message, setMessage] = useState("");
  function onSave() {
    setMessage(`Saved ${profile.name}`);
  }
  return (
    <Stack width={720} maxWidth="100%" height={640} background="canvas">
      <DetailPage
        scrollbarLabel="Scroll profile"
        toolbar={
          <PageToolbar
            center={<Text variant="subheading">Profile</Text>}
            actions={
              <Button type="button" variant="toolbar" aria-label="More actions">
                <Icon name="more" />
              </Button>
            }
          >
            <Button type="button" variant="toolbar" aria-label="Back to people">
              <Icon name="back" />
            </Button>
          </PageToolbar>
        }
      >
        <SectionGroup>
          <Section aria-labelledby="detail-profile">
            <SectionHeading
              title="Personal information"
              titleId="detail-profile"
              actions={
                <Button type="button" variant="solid" onClick={onSave}>
                  Save
                </Button>
              }
            />
            <Grid columns={2} below={{ width: 480, columns: 1 }} gap="sm">
              <FormField label="Display name" htmlFor="detail-name">
                <input
                  id="detail-name"
                  value={profile.name}
                  onChange={(event) =>
                    setProfile({ ...profile, name: event.target.value })
                  }
                />
              </FormField>
              <FormField label="Locale" htmlFor="detail-locale">
                <input
                  id="detail-locale"
                  value={profile.locale}
                  onChange={(event) =>
                    setProfile({ ...profile, locale: event.target.value })
                  }
                />
              </FormField>
            </Grid>
            <FormField label="Bio" htmlFor="detail-bio">
              <textarea
                id="detail-bio"
                rows={3}
                value={profile.bio}
                onChange={(event) =>
                  setProfile({ ...profile, bio: event.target.value })
                }
              />
            </FormField>
            <Box paddingX={10}>
              <Text variant="caption" role="status">
                {message || "No unsaved changes"}
              </Text>
            </Box>
          </Section>
          <Section aria-labelledby="detail-activity">
            <SectionHeading title="Activity" titleId="detail-activity" />
            <Stack gap="sm">
              {activity.map((entry) => (
                <Stack key={entry.id} direction="row" gap="md">
                  <Text width="fill" truncate>
                    {entry.text}
                  </Text>
                  <Text variant="caption" shrink={0}>
                    {entry.when}
                  </Text>
                </Stack>
              ))}
              <Divider decorative />
              <Text variant="muted">Older activity is kept for 90 days.</Text>
            </Stack>
          </Section>
        </SectionGroup>
      </DetailPage>
    </Stack>
  );
}
