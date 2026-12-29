import { showCode } from "../code/reveal";
import { Glyph } from "../icons";
import { keepEdges, runsOf } from "../state/runs";
import { attributeLine } from "../state/source";
import { useStudio } from "../state/store";
import { previewProps } from "../canvas/preview";
import {
  enterField,
  keepsValue,
  leaveField,
  Row,
  useDraft,
  useLeaving,
  type FieldProps,
} from "./fields";

/** Text in an area that grows, since it can be longer than a line. Enter saves it. */
function TextArea({
  layer,
  field,
  label,
}: FieldProps & {
  label: string;
}) {
  const { draft, typing, isSent, start, cancel, save } = useDraft(
    layer,
    field.name,
  );
  const value = String(field.value ?? "");
  const run = field.name !== "content";
  const finish = (leaving: boolean) => {
    if (draft === undefined || isSent()) return;
    if (!leaving || draft.trim())
      return void save(run ? keepEdges(value, draft) : draft);
    if (value.trim()) keepsValue();
    cancel();
  };
  useLeaving(() => finish(true));
  return (
    <textarea
      aria-label={label}
      rows={1}
      maxLength={10_000}
      placeholder={"mixed" in field ? "Mixed" : undefined}
      data-idle={!typing}
      value={draft ?? (run ? value.trim() : value)}
      onChange={(e) => {
        const text = e.target.value.replace(/\s*\n\s*/g, " ");
        start(text);
        // The canvas shows it at once, and the file gets it at the end.
        previewProps(layer.id, {
          [field.name]: run ? keepEdges(value, text) : text,
        });
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") return leaveField(e, typing, cancel);
        if (e.key !== "Enter") return;
        e.preventDefault();
        finish(false);
        enterField(e.currentTarget, true);
      }}
      onBlur={() => finish(true)}
    />
  );
}

export const ContentField = ({ layer, field }: FieldProps) => (
  <Row label="Text">
    <TextArea layer={layer} field={field} label="Text" />
  </Row>
);

/** Text next to code or elements. The words can be edited, and the rest keeps its place. */
export function MixedContent({ layer }: { layer: FieldProps["layer"] }) {
  const runs = runsOf(layer);
  const model = useStudio((s) => s.model);
  return (
    <Row label="Text">
      <div className="content-runs" role="group" aria-label="Text parts">
        {runs.map((field, i) => {
          if (!field.locked)
            return (
              <TextArea
                key={field.name}
                layer={layer}
                field={field}
                label={`Text part ${i + 1}`}
              />
            );
          const line = field.line ?? attributeLine(layer, "content");
          // An element in the text that is a layer of its own is reached there.
          const what = field.locked.startsWith("<") ? "Element" : "Set in code";
          return (
            <button
              key={field.name}
              type="button"
              className="content-code"
              data-nox-focus-ring=""
              title={`${what}: ${field.locked}. Open line ${line} of ${model.file}.`}
              aria-label={`${what}, line ${line}: ${field.locked}`}
              onClick={() => showCode(line)}
            >
              <Glyph name="lock" size={10} />
              <code>{field.locked}</code>
            </button>
          );
        })}
      </div>
    </Row>
  );
}
