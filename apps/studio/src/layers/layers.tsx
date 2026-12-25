import { Fragment, useRef, useState } from "react";
import {
  ActionMenu,
  Box,
  PanelItem,
  ScrollArea,
  Section,
  SectionHeading,
  Stack,
  Text,
} from "@lesomnus/nox";
import { AddIcon } from "@lesomnus/nox/icons/semantic";
import { available, type Layer } from "../../../../tooling/catalog";
import { glyph } from "../glyphs";
import {
  activeLayer,
  isBusy,
  layersOf,
  move,
  select,
  send,
  setMode,
  useStudio,
} from "../state/store";
import { subtreeEnd } from "../state/tree";

export function Layers() {
  const layers = useStudio(layersOf);
  const { file, revision } = useStudio((s) => s.model);
  const active = useStudio(activeLayer);
  const design = useStudio((s) => s.mode === "design");
  const staged = useStudio((s) => !!s.staged);
  const busy = useStudio(isBusy);
  const [moving, setMoving] = useState<Layer>();
  const [rowHeight, setRowHeight] = useState(0);
  const [over, setOver] = useState<number>();
  const motion = useRef({ y: 0, direction: 0 });
  const sourceIndex = moving ? layers.indexOf(moving) : -1;
  const canDrop = (index: number) =>
    design &&
    !busy &&
    sourceIndex >= 0 &&
    sourceIndex !== index &&
    moving?.reorderGroup &&
    moving.reorderGroup === layers[index].reorderGroup;
  function endMove() {
    setMoving(undefined);
    setOver(undefined);
  }
  const destination = over !== undefined && canDrop(over) ? over : undefined;
  const after = destination !== undefined && sourceIndex < destination;
  // A container and its descendants occupy a single slot in its parent.
  const slot =
    destination === undefined
      ? undefined
      : after
        ? subtreeEnd(layers, destination) - 1
        : destination - 1;
  function locateDrop(e: React.DragEvent<HTMLDivElement>) {
    if (!moving) return;
    // Drag enter and drag over can repeat at the same point as rows animate.
    const pointer = motion.current;
    if (pointer.y !== e.clientY) {
      pointer.direction = Math.sign(e.clientY - pointer.y);
      pointer.y = e.clientY;
    }
    const target = e.target as Element;
    const row = target.closest<HTMLElement>("[data-layer-index]");
    let index = destination;
    if (row) {
      index = Number(row.dataset.layerIndex);
      // The move command uses the final sibling index. Crossing a row back
      // toward the source puts the gap on its near side in the original list.
      const step = pointer.direction;
      if (canDrop(index) && step === Math.sign(sourceIndex - index)) {
        do {
          index += step;
        } while (layers[index].reorderGroup !== moving.reorderGroup);
      }
    } else if (target !== e.currentTarget && !target.closest(".layer-slot")) {
      index = undefined;
    }
    if (index === undefined || !canDrop(index)) {
      setOver(undefined);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOver(index);
  }
  return (
    <Section aria-label="Layers" className="studio-pane tree">
      <SectionHeading
        title="Layers"
        actions={
          <ActionMenu
            label="Insert component"
            triggerContent={
              <>
                <AddIcon />
                Add
              </>
            }
            disabled={!design || busy || !active?.container}
            disabledReason="Select a container in Design mode"
            items={(active ? available(active.name) : []).map((name) => ({
              label: name,
              run: () =>
                active &&
                send({ type: "insert", id: active.id, name, revision }),
            }))}
          />
        }
      />
      <ScrollArea scrollbarLabel="Scroll layers">
        <Stack
          className="layer-list"
          data-staged={staged}
          onDragLeave={(e) => {
            if (
              e.relatedTarget instanceof Node &&
              e.currentTarget.contains(e.relatedTarget)
            )
              return;
            setOver(undefined);
          }}
          onDragOver={locateDrop}
          onDragEnter={locateDrop}
          onDrop={(e) => {
            if (!moving || destination === undefined) return;
            e.preventDefault();
            endMove();
            void move(moving.id, layers[destination].id);
          }}
        >
          <Stack direction="row" align="center" gap="sm" padding="sm">
            <Text variant="muted">◇</Text>
            <Text truncate>{file}</Text>
          </Stack>
          {layers.map((l, index) => (
            <Fragment key={l.id}>
              <PanelItem
                type="button"
                data-layer-index={index}
                data-moving={moving === l}
                aria-pressed={active === l}
                style={{ paddingLeft: 12 + l.depth * 14 }}
                title={l.opening}
                draggable={design && !busy && !!l.reorderGroup}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("application/x-nox-layer", l.id);
                  setRowHeight(e.currentTarget.getBoundingClientRect().height);
                  motion.current = { y: e.clientY, direction: 0 };
                  setMoving(l);
                }}
                onDragEnd={endMove}
                onClick={() => {
                  select(l.id);
                  setMode("design");
                }}
              >
                <Text className="glyph" variant="mono" aria-hidden="true">
                  {glyph[l.name]}
                </Text>
                {l.name}
                <Text as="small" truncate variant="muted">
                  {l.fields.find((f) => f.name === "content")?.value}
                </Text>
              </PanelItem>
              <Box
                aria-hidden="true"
                className="layer-slot"
                data-drop={
                  slot === index ? (after ? "after" : "before") : undefined
                }
                height={slot === index ? rowHeight : 0}
              />
            </Fragment>
          ))}
        </Stack>
      </ScrollArea>
    </Section>
  );
}
