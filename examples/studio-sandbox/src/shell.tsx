import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Box, Stack, Text } from "@lesomnus/nox";
import { useBackend } from "./backend/backend";

/** What is around every page. */
export function Shell({ children }: { children: ReactNode }) {
  const { session } = useBackend();
  return (
    <Box background="canvas" color="text" minHeight="100dvh">
      <Stack as="nav" direction="row" gap="lg" padding="md">
        <Text weight="bold">Stock</Text>
        <Link to="/assets">Assets</Link>
        <Text color="muted">Signed in as {session.name}</Text>
      </Stack>
      {children}
    </Box>
  );
}
