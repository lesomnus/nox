import { Button, Stack, Text } from "@lesomnus/nox";
import { isBusy, setState, useStudio } from "../state/store";

export function StatusBar() {
  const file = useStudio((s) => s.model.file);
  const error = useStudio((s) => s.error);
  const busy = useStudio(isBusy);
  const design = useStudio((s) => s.mode === "design");
  return (
    <Stack
      direction="row"
      align="center"
      justify="space-between"
      className="studio-status"
    >
      <Text variant="muted">{file}</Text>
      {error ? (
        <Button
          type="button"
          role="alert"
          onClick={() => setState({ error: "" })}
        >
          {error} ×
        </Button>
      ) : (
        <Text variant="muted">
          {busy ? "Saving…" : design ? "Editing TSX" : "Interactive preview"}
        </Text>
      )}
    </Stack>
  );
}
