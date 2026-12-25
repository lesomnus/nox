import {
  Component,
  useLayoutEffect,
  useMemo,
  type ComponentType,
  type ReactNode,
} from "react";
import { Button, Text } from "@lesomnus/nox";
import { isInline } from "../state/nesting";
import { useStudio } from "../state/store";
import { dom, nodeOf, watchGeometry } from "./dom";

/** Keep Studio usable when the screen throws. A new version tries again. */
class Boundary extends Component<
  { screen: ComponentType; children: ReactNode },
  { error?: Error; screen?: ComponentType }
> {
  state: { error?: Error; screen?: ComponentType } = {};
  static getDerivedStateFromError = (error: unknown) => ({
    error: error instanceof Error ? error : new Error(String(error)),
  });
  static getDerivedStateFromProps(
    props: { screen: ComponentType },
    state: { screen?: ComponentType },
  ) {
    return props.screen === state.screen
      ? null
      : { screen: props.screen, error: undefined };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="screen-error" role="alert">
        <Text as="strong">This screen could not render</Text>
        <Text variant="mono">{error.message}</Text>
        <Button
          type="button"
          variant="outline"
          onClick={() => this.setState({ error: undefined })}
        >
          Try again
        </Button>
      </div>
    );
  }
}

/** The running screen. Studio adds attributes and styles, never elements. */
export function Artboard() {
  const Screen = useStudio((s) => s.Screen);
  const staged = useStudio((s) => s.staged);
  const design = useStudio((s) => s.mode === "design");
  const width = useStudio((s) => s.frameWidth);
  const layers = useStudio((s) => s.model.layers);

  useLayoutEffect(() => {
    if (!staged) return;
    const node = nodeOf(staged.from);
    const to = nodeOf(staged.to);
    const parent = node?.parentNode;
    if (!node || !to || !parent || parent !== to.parentNode) return;
    const originalNext = node.nextSibling;
    parent.insertBefore(node, staged.after ? to.nextSibling : to);
    return () => {
      if (
        node.parentNode === parent &&
        (!originalNext || originalNext.parentNode === parent)
      )
        parent.insertBefore(node, originalNext);
    };
  }, [staged]);
  useLayoutEffect(() => (dom.art ? watchGeometry(dom.art) : undefined), []);

  const screen = useMemo(
    () => (
      <Boundary screen={Screen}>
        <Screen />
      </Boundary>
    ),
    [Screen],
  );
  // An empty container has no size, so give it one while designing.
  const empty = layers
    .filter((l) => l.container && !isInline(l))
    .map((l) => `.art[data-design] [data-nox-node="${l.id}"]:empty`)
    .join(",");
  return (
    <>
      {empty && (
        <style>{`${empty}{min-width:48px;min-height:32px;outline:1px dashed var(--studio-empty);outline-offset:-1px}`}</style>
      )}
      <div
        ref={(node) => {
          dom.art = node;
        }}
        className="art"
        data-design={design || undefined}
        inert={design}
        style={{ width }}
      >
        {screen}
      </div>
    </>
  );
}
