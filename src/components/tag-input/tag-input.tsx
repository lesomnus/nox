import {
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type ComponentPropsWithoutRef,
} from "react";
import { useUI, type UITranslate } from "../../providers/ui-provider";
import styles from "./tag-input.module.css";

export type TagInputItem = { kind: "tag" | "text"; value: string };
export type TagInputProps = Pick<
  ComponentPropsWithoutRef<"div">,
  "id" | "className" | "style" | "aria-describedby"
> & {
  label: string;
  value: readonly TagInputItem[];
  disabled?: boolean;
  onChange: (value: TagInputItem[]) => void;
};

const chipSelector = "[data-tag]";
const removeSelector = "[data-tag-remove]";

function readItems(root: Node): TagInputItem[] {
  const items: TagInputItem[] = [];
  function read(node: Node) {
    if (node instanceof Text) {
      if (!node.data) return;
      const previous = items.at(-1);
      if (previous?.kind === "text") previous.value += node.data;
      else items.push({ kind: "text", value: node.data });
    } else if (node instanceof HTMLElement && node.dataset.tag !== undefined) {
      items.push({ kind: "tag", value: node.dataset.tag });
    } else {
      node.childNodes.forEach(read);
    }
  }
  root.childNodes.forEach(read);
  return items;
}

function commitDelimited(items: readonly TagInputItem[]): TagInputItem[] {
  return items.flatMap((item) => {
    if (item.kind === "tag") return [item];
    const parts = item.value.split(",");
    const rest = parts.pop() ?? "";
    const tags = parts
      .map((part) => part.trim())
      .filter(Boolean)
      .map((value) => ({ kind: "tag", value }) as const);
    return rest ? [...tags, { kind: "text", value: rest }] : tags;
  });
}

/** Return the tags to submit, including any text still being edited. */
export function tagInputValues(items: readonly TagInputItem[]) {
  return commitDelimited(items)
    .map((item) => (item.kind === "text" ? item.value.trim() : item.value))
    .filter(Boolean);
}

function chip(value: string, disabled: boolean, t: UITranslate) {
  const element = document.createElement("span");
  element.className = styles.chip;
  element.contentEditable = "false";
  element.dataset.tag = value;

  const label = document.createElement("span");
  label.className = styles.chipLabel;
  label.textContent = label.title = value;

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = styles.remove;
  remove.dataset.tagRemove = "";
  remove.disabled = disabled;
  remove.setAttribute("aria-label", t("Remove tag {tag}", { tag: value }));
  element.append(label, remove);
  return element;
}

function renderItems(
  editor: HTMLElement,
  items: readonly TagInputItem[],
  disabled: boolean,
  t: UITranslate,
) {
  editor.replaceChildren(
    ...items.map((item) =>
      item.kind === "tag"
        ? chip(item.value, disabled, t)
        : document.createTextNode(item.value),
    ),
  );
}

function selectedRange(editor: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (
    editor.contains(range.startContainer) &&
    editor.contains(range.endContainer)
  )
    return range;
}

function setSelection(range: Range) {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

type CaretPoint = { node: Node; offset: number };

function chipEdge(chip: HTMLElement, after: boolean): CaretPoint {
  const range = document.createRange();
  if (after) range.setStartAfter(chip);
  else range.setStartBefore(chip);
  return { node: range.startContainer, offset: range.startOffset };
}

function caretAtPointer(
  editor: HTMLElement,
  x: number,
  forward?: boolean,
): CaretPoint {
  const { left, right, top, height } = editor.getBoundingClientRect();
  const visibleX = Math.max(left + 1, Math.min(x, right - 1));
  const y = top + height / 2;
  // Chips are atomic, even when the browser's text hit test alternates between
  // their label, remove button and adjacent caret positions.
  const hit = document
    .elementFromPoint(visibleX, y)
    ?.closest<HTMLElement>(chipSelector);
  if (hit && editor.contains(hit)) {
    const box = hit.getBoundingClientRect();
    return chipEdge(hit, forward ?? visibleX >= box.left + box.width / 2);
  }

  const caret = document.caretPositionFromPoint?.(visibleX, y);
  const range = caret ? undefined : document.caretRangeFromPoint?.(visibleX, y);
  const node = caret?.offsetNode ?? range?.startContainer;
  const offset = caret?.offset ?? range?.startOffset;
  if (node && offset !== undefined && editor.contains(node)) {
    const tag = (
      node instanceof HTMLElement ? node : node.parentElement
    )?.closest<HTMLElement>(chipSelector);
    if (!tag) return { node, offset };
    const rect = tag.getBoundingClientRect();
    return chipEdge(tag, visibleX >= rect.left + rect.width / 2);
  }
  return {
    node: editor,
    offset: (forward ?? x > left) ? editor.childNodes.length : 0,
  };
}

function setCaret(editor: HTMLElement, offset: number) {
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  // After rendering, each chip is a direct child and contributes one caret step.
  for (const node of editor.childNodes) {
    if (offset === 0) {
      range.setStartBefore(node);
      break;
    }
    if (node instanceof Text) {
      if (offset <= node.length) {
        range.setStart(node, offset);
        break;
      }
      offset -= node.length;
    } else {
      offset--;
    }
  }
  range.collapse(true);
  setSelection(range);
  if (
    range.endContainer === editor &&
    range.endOffset === editor.childNodes.length
  ) {
    editor.scrollLeft = editor.scrollWidth;
  }
}

function itemsBeforeCaret(editor: HTMLElement) {
  const selected = selectedRange(editor);
  if (!selected) return;
  const before = document.createRange();
  before.selectNodeContents(editor);
  before.setEnd(selected.endContainer, selected.endOffset);
  return readItems(before.cloneContents());
}

function copySelection(event: ClipboardEvent<HTMLDivElement>) {
  const range = selectedRange(event.currentTarget);
  if (!range || range.collapsed) return;
  const items = readItems(range.cloneContents());
  const separator = items.some((item) => item.kind === "tag") ? ", " : "";
  event.clipboardData.setData(
    "text/plain",
    items.map((item) => item.value).join(separator),
  );
  event.preventDefault();
  return range;
}

/** Edit text and atomic tags in a single, selectable field. */
export function TagInput({
  label,
  value,
  disabled = false,
  onChange,
  className = "",
  ...props
}: TagInputProps) {
  const { t } = useUI();
  const ref = useRef<HTMLDivElement>(null);
  const rendered = useRef<readonly TagInputItem[]>(undefined);
  const composing = useRef(false);
  const mousePointer = useRef<number>(undefined);
  const drag = useRef<{
    id: number;
    chip?: HTMLElement;
    anchor: CaretPoint;
    extend: boolean;
    x: number;
  }>(undefined);

  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor) return;
    // Leave native text and selection intact when the parent echoes an edit.
    const previous = rendered.current;
    if (
      value !== previous &&
      (value.length !== previous?.length ||
        value.some(
          (item, index) =>
            item.kind !== previous[index].kind ||
            item.value !== previous[index].value,
        ))
    ) {
      renderItems(editor, value, disabled, t);
    }
    rendered.current = value;
    editor
      .querySelectorAll<HTMLButtonElement>(removeSelector)
      .forEach((button) => {
        button.disabled = disabled;
        const tag =
          button.closest<HTMLElement>(chipSelector)?.dataset.tag ?? "";
        button.setAttribute("aria-label", t("Remove tag {tag}", { tag }));
      });
  }, [value, disabled, t]);

  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor) return;
    const doc = editor.ownerDocument;
    const syncSelection = () => {
      const selection = doc.getSelection();
      const range =
        selection?.rangeCount && !selection.isCollapsed
          ? selection.getRangeAt(0)
          : undefined;
      editor.querySelectorAll(chipSelector).forEach((chip) => {
        chip.toggleAttribute(
          "data-selected",
          range?.intersectsNode(chip) ?? false,
        );
      });
    };
    doc.addEventListener("selectionchange", syncSelection);
    syncSelection();
    return () => doc.removeEventListener("selectionchange", syncSelection);
  }, []);

  function update(editor: HTMLElement) {
    let next = readItems(editor);
    if (next.some((item) => item.kind === "text" && item.value.includes(","))) {
      const before = itemsBeforeCaret(editor);
      const offset =
        before &&
        commitDelimited(before).reduce(
          (length, item) =>
            length + (item.kind === "tag" ? 1 : item.value.length),
          0,
        );
      next = commitDelimited(next);
      renderItems(editor, next, disabled, t);
      if (offset !== undefined) setCaret(editor, offset);
    }
    rendered.current = next;
    onChange(next);
  }

  function insertText(editor: HTMLElement, text: string) {
    const range = selectedRange(editor);
    if (!range) return;
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    setSelection(range);
    update(editor);
  }

  return (
    <div
      {...props}
      className={`${styles.input} ${className}`.trim()}
      ref={ref}
      data-tag-input=""
      data-nox-focus-ring=""
      role="textbox"
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      contentEditable={!disabled}
      suppressContentEditableWarning
      onInput={(event) => {
        if (!composing.current) update(event.currentTarget);
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={(event) => {
        composing.current = false;
        update(event.currentTarget);
      }}
      onKeyDown={(event) => {
        const editor = event.currentTarget;
        if (
          event.target !== editor ||
          composing.current ||
          event.nativeEvent.isComposing
        )
          return;
        if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          const end = event.key === "End";
          const selection = window.getSelection();
          const offset = end ? editor.childNodes.length : 0;
          if (
            event.shiftKey &&
            selection?.anchorNode &&
            editor.contains(selection.anchorNode)
          ) {
            selection.extend(editor, offset);
          } else {
            selection?.collapse(editor, offset);
          }
          editor.scrollLeft = end ? editor.scrollWidth : 0;
          return;
        }
        if (event.key !== "Enter") return;
        event.preventDefault();
        const last = itemsBeforeCaret(editor)?.at(-1);
        if (last?.kind === "text" && last.value.trim()) insertText(editor, ",");
      }}
      onPaste={(event) => {
        if (disabled) return;
        event.preventDefault();
        insertText(
          event.currentTarget,
          event.clipboardData.getData("text/plain").replace(/\r?\n/g, ","),
        );
      }}
      onCopy={copySelection}
      onCut={(event) => {
        if (disabled) return;
        const range = copySelection(event);
        if (!range) return;
        range.deleteContents();
        range.collapse(true);
        setSelection(range);
        update(event.currentTarget);
      }}
      onDrop={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        mousePointer.current =
          event.pointerType === "mouse" && event.button === 0
            ? event.pointerId
            : undefined;
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (
          !start ||
          start.id !== event.pointerId ||
          Math.abs(event.clientX - start.x) < 3
        )
          return;
        const editor = event.currentTarget;
        if (
          !editor.contains(start.anchor.node) ||
          (start.chip && !editor.contains(start.chip))
        )
          return;
        const { left, right } = editor.getBoundingClientRect();
        if (event.clientX < left)
          editor.scrollLeft -= Math.min(left - event.clientX, 20);
        if (event.clientX > right)
          editor.scrollLeft += Math.min(event.clientX - right, 20);
        const forward = event.clientX > start.x;
        const anchor =
          start.chip && !start.extend
            ? chipEdge(start.chip, !forward)
            : start.anchor;
        const focus = caretAtPointer(editor, event.clientX, forward);
        const selection = window.getSelection();
        if (
          !selection ||
          (selection.anchorNode === anchor.node &&
            selection.anchorOffset === anchor.offset &&
            selection.focusNode === focus.node &&
            selection.focusOffset === focus.offset)
        )
          return;
        selection.setBaseAndExtent(
          anchor.node,
          anchor.offset,
          focus.node,
          focus.offset,
        );
      }}
      onLostPointerCapture={(event) => {
        drag.current = undefined;
        event.currentTarget.removeAttribute("data-selecting");
      }}
      onMouseDown={(event) => {
        if (
          disabled ||
          event.button !== 0 ||
          !(event.target instanceof Element)
        )
          return;
        if (event.target.closest(removeSelector)) {
          event.preventDefault();
          return;
        }
        const editor = event.currentTarget;
        const pointer = mousePointer.current;
        if (
          pointer === undefined ||
          event.detail > 1 ||
          !editor.querySelector(chipSelector)
        )
          return;
        // Own the whole drag so native text selection and chip boundaries cannot compete.
        event.preventDefault();
        const position = caretAtPointer(editor, event.clientX);
        const selection = window.getSelection();
        const extend =
          event.shiftKey &&
          !!selection?.anchorNode &&
          editor.contains(selection.anchorNode);
        const anchor =
          extend && selection?.anchorNode
            ? { node: selection.anchorNode, offset: selection.anchorOffset }
            : position;
        editor.focus({ preventScroll: true });
        selection?.setBaseAndExtent(
          anchor.node,
          anchor.offset,
          position.node,
          position.offset,
        );
        drag.current = {
          id: pointer,
          chip: event.target.closest<HTMLElement>(chipSelector) ?? undefined,
          anchor,
          extend,
          x: event.clientX,
        };
        editor.setAttribute("data-selecting", "");
        editor.setPointerCapture(pointer);
      }}
      onClick={(event) => {
        if (!(event.target instanceof Element)) return;
        const tag = event.target
          .closest(removeSelector)
          ?.closest<HTMLElement>(chipSelector);
        if (!tag || disabled) return;
        const editor = event.currentTarget;
        editor.focus({ preventScroll: true });
        const caret = document.createRange();
        caret.setStartBefore(tag);
        caret.collapse(true);
        tag.remove();
        setSelection(caret);
        update(editor);
      }}
    />
  );
}
