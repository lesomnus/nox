import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { iconOf } from "../layers/row";
import {
  layerById,
  nameOfLayer,
  openInsert,
  removeLayers,
  select,
  useStudio,
} from "../state/store";
import { Row, type FieldProps } from "./fields";
import { labelOf, spokenWithin } from "./sections";

/** A property that holds an element, such as `icon` or `actions`. */
export function SlotField({ layer, field }: FieldProps) {
  const inside = useStudio((s) => layerById(s, field.filled ?? ""));
  const name = spokenWithin(field.name, layer);
  const put = () => openInsert({ parent: layer.id, slot: field.name });
  return (
    <Row label={labelOf(field.name, layer)}>
      {inside ? (
        <>
          <button
            type="button"
            className="slot-value"
            data-nox-focus-ring=""
            aria-label={`Select ${nameOfLayer(inside)} in ${name}`}
            title="Select this layer"
            onClick={() => select(inside.id)}
          >
            <Glyph name={iconOf(inside)} size={14} />
            <span>{nameOfLayer(inside)}</span>
          </button>
          <button
            type="button"
            className="slot-button"
            data-nox-focus-ring=""
            aria-label={`Replace ${name}`}
            title="Put another component here"
            onClick={put}
          >
            <Glyph name="repeat" size={12} />
          </button>
          {!field.required && (
            <button
              type="button"
              className="slot-button"
              data-nox-focus-ring=""
              aria-label={`Remove ${name}`}
              title="Remove this layer"
              onClick={() => void removeLayers([inside.id], [layer.id])}
            >
              <CloseIcon size={12} />
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          className="slot-value"
          data-empty=""
          data-nox-focus-ring=""
          aria-label={`Insert into ${name}`}
          title={`Choose a component for ${field.name}`}
          onClick={put}
        >
          <AddIcon size={12} />
          <span>Add…</span>
        </button>
      )}
    </Row>
  );
}

/** Beside a text that could be an element instead. */
export function UseElement({ layer, field }: FieldProps) {
  return (
    <button
      type="button"
      className="slot-button"
      data-nox-focus-ring=""
      aria-label={`Insert into ${spokenWithin(field.name, layer)}`}
      title="Use a component instead of text"
      onClick={() => openInsert({ parent: layer.id, slot: field.name })}
    >
      <AddIcon size={12} />
    </button>
  );
}
