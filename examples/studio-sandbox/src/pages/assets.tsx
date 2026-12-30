import { Link } from "react-router-dom";
import { Alert, EmptyState, Stack, Text } from "@lesomnus/nox";
import { useAnswer, useBackend } from "../backend/backend";
import type { Asset } from "../backend/protocol";

export function Assets() {
  const { session } = useBackend();
  const { value: assets, error } = useAnswer<Asset[]>("assets");
  return (
    <Stack as="main" padding="lg" gap="md">
      <Text as="h1">Assets</Text>
      {error && <Alert tone="danger">{error}</Alert>}
      {!assets && !error && <Text>Loading assets…</Text>}
      {assets?.length === 0 && <EmptyState title="No assets yet" />}
      {assets?.map(({ id, name, place }) => (
        <Stack key={id} direction="row" gap="sm">
          <Link to={`/assets/${id}`}>{name}</Link>
          <Text color="muted">{place}</Text>
        </Stack>
      ))}
      <Text color="muted">
        {session.name}, start {session.starts ?? "unknown"}
      </Text>
    </Stack>
  );
}
