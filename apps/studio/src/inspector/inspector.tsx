import {
  Divider,
  Form,
  ScrollArea,
  Section,
  SectionHeading,
  Stack,
  Text,
} from "@lesomnus/nox";
import { preview } from "../canvas/preview";
import { glyph } from "../glyphs";
import { activeLayer, isBusy, send, useStudio } from "../state/store";
import { Control } from "./fields";

export function Inspector() {
  const active = useStudio(activeLayer);
  const design = useStudio((s) => s.mode === "design");
  const busy = useStudio(isBusy);
  const revision = useStudio((s) => s.model.revision);
  return (
    <Section className="studio-pane inspector" aria-label="Properties">
      <SectionHeading title="Properties" />
      <ScrollArea scrollbarLabel="Scroll properties">
        {active && (
          <>
            <Stack direction="row" align="center" gap="sm" className="selected">
              <Text variant="mono" aria-hidden="true">
                {glyph[active.name]}
              </Text>
              {active.name}
            </Stack>
            <Divider decorative />
            <Form
              as="fieldset"
              columns={1}
              disabled={!design || busy}
              key={active.id}
            >
              {active.fields.map((f) => (
                <Control
                  field={f}
                  key={f.name}
                  revision={revision}
                  save={(name, value, revision) =>
                    void send({
                      type: "set",
                      id: active.id,
                      name,
                      value,
                      revision,
                    })
                  }
                  preview={(name, value) => preview(active.id, name, value)}
                />
              ))}
              {!active.fields.length && <small>No editable properties</small>}
            </Form>
            <Divider decorative />
            <Section className="source">
              <SectionHeading
                title="Source"
                actions={<Text variant="muted">Ln {active.line}</Text>}
              />
              <pre>{active.opening}</pre>
            </Section>
          </>
        )}
      </ScrollArea>
    </Section>
  );
}
