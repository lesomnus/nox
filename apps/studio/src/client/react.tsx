import {
  Component,
  useCallback,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type RefObject,
} from "react";
import type { Chat } from "./chat";
import type { StudioClient } from "./client";
import { applyOverlay, type StyleOf } from "./overlay";
import { evaluated, type RunningScreen, type ScreenHost } from "./screen";
import type { EditSession } from "./session";

export const useEditState = (edit: EditSession) =>
  useSyncExternalStore(edit.subscribe, edit.getState);

/** The messages and the progress of a conversation. */
export const useChat = (chat: Chat) =>
  useSyncExternalStore(chat.subscribe, chat.getState);

/** The live state of the edit server: tasks, sessions, history, selections. */
export function useServerState(client: StudioClient) {
  const subscribe = useCallback(
    (changed: () => void) => client.listen(changed),
    [client],
  );
  return useSyncExternalStore(subscribe, () => client.state);
}

/**
 * Draws edits the screen does not show yet. `root` contains the `ScreenBoundary`. Call the result
 * as the `leave` of `followScreen`.
 */
export function useOverlay(
  edit: EditSession,
  root: RefObject<HTMLElement | null>,
  screen: RunningScreen,
  styleOf?: StyleOf,
) {
  const { overlay } = useEditState(edit);
  const clear = useRef(() => {});
  useLayoutEffect(() => {
    if (!root.current) return;
    clear.current = applyOverlay(root.current, overlay, styleOf);
    return () => clear.current();
  }, [overlay, root, screen, styleOf]);
  return clear;
}

type Props = {
  edit: ScreenHost;
  screen: RunningScreen;
  /** The element around this one, which contains nothing else. */
  root: RefObject<HTMLElement | null>;
  /** Called with the version that is on the screen, which is not `screen` if that throws. */
  onShow?: (screen: RunningScreen) => void;
};
type State = { screen: RunningScreen; failed: boolean };

/**
 * Renders the screen. If a version throws, what the last good one looked like stays, and the error
 * is reported. A new `screen` object tries again.
 */
export class ScreenBoundary extends Component<Props, State> {
  state: State = { screen: this.props.screen, failed: false };
  private last: string | undefined;
  private running: { of: ComponentType; element: ReactElement } | undefined;

  static getDerivedStateFromProps({ screen }: Props, state: State) {
    return screen === state.screen ? null : { screen, failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidMount() {
    this.settled();
  }

  componentDidUpdate(before: Props) {
    if (before.screen !== this.props.screen) this.settled();
  }

  componentDidCatch(error: unknown) {
    const { edit, screen } = this.props;
    // React may try a version before `screen` names it.
    const { revision } = evaluated()?.model ?? screen.model;
    edit.renderFailed(revision, error);
  }

  render() {
    const Screen = this.props.screen.component;
    if (!this.state.failed) {
      // React has rendered a new version of the same component when `screen` names it. The same
      // element keeps it from doing all of that again.
      if (this.running?.of !== Screen)
        this.running = { of: Screen, element: <Screen /> };
      return this.running.element;
    }
    this.running = undefined;
    // React has replaced the old component already, but not yet what it drew.
    this.last ??= this.props.root.current?.innerHTML ?? "";
    return (
      <div
        style={{ display: "contents" }}
        dangerouslySetInnerHTML={{ __html: this.last }}
      />
    );
  }

  private settled() {
    const { edit, screen, onShow } = this.props;
    if (this.state.failed) return;
    this.last = undefined;
    edit.renderSucceeded(screen.model.revision);
    onShow?.(screen);
  }
}
