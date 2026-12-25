import {
  Button,
  PageToolbar,
  SegmentedControl,
  Stack,
  Text,
} from "@lesomnus/nox";
import {
  canRedo,
  canUndo,
  isBusy,
  redo,
  setMode,
  undo,
  useStudio,
} from "../state/store";

export function Toolbar() {
  const mode = useStudio((s) => s.mode);
  const busy = useStudio(isBusy);
  const undoable = useStudio(canUndo);
  const redoable = useStudio(canRedo);
  return (
    <PageToolbar
      className="studio-top"
      center={
        <Stack align="center">
          <SegmentedControl
            label="Editor mode"
            value={mode}
            options={[
              { value: "design", label: "Design" },
              { value: "preview", label: "Preview" },
            ]}
            onChange={(value) =>
              setMode(value === "preview" ? "preview" : "design")
            }
          />
        </Stack>
      }
      actions={
        <>
          <Button
            type="button"
            variant="toolbar"
            aria-label="Undo"
            title="Undo"
            disabled={busy || !undoable}
            onClick={() => void undo()}
          >
            ↶
          </Button>
          <Button
            type="button"
            variant="toolbar"
            aria-label="Redo"
            title="Redo"
            disabled={busy || !redoable}
            onClick={() => void redo()}
          >
            ↷
          </Button>
        </>
      }
    >
      <Stack direction="row" align="center" gap="xs" className="studio-brand">
        <b aria-hidden="true">N</b>
        <Text as="strong">Nox</Text>
        <Text variant="muted">Studio</Text>
      </Stack>
    </PageToolbar>
  );
}
