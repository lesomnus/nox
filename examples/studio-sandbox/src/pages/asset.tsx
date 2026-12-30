import { useState } from "react";
import { useParams } from "react-router-dom";
import { Alert, Button, Stack, Text } from "@lesomnus/nox";
import { useAnswer, useBackend } from "../backend/backend";
import type { Asset } from "../backend/protocol";

export function AssetPage() {
  const { id = "" } = useParams();
  const { call } = useBackend();
  const { value, error } = useAnswer<Asset>("asset", { id });
  const [renamed, setRenamed] = useState<Asset>();
  const asset = renamed ?? value;
  return (
    <Stack as="main" padding="lg" gap="md">
      <Text as="h1">{asset?.name ?? "Asset"}</Text>
      {error && <Alert tone="danger">{error}</Alert>}
      {asset && (
        <>
          <Text color="muted">
            {asset.id} in {asset.place}
          </Text>
          <Button
            onClick={() =>
              void call<Asset>("rename", {
                id,
                name: `${asset.name}, checked`,
              }).then(setRenamed)
            }
          >
            Mark as checked
          </Button>
        </>
      )}
    </Stack>
  );
}
