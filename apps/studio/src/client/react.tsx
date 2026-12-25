import {
  Component,
  useCallback,
  useLayoutEffect,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import type { Model } from "../../../../tooling/catalog";
import type { Chat } from "./chat";
import type { StudioClient } from "./client";
import { applyOverlay } from "./overlay";
import type { EditSession } from "./session";

export type ScreenModule = { default: ComponentType; __nox: Model };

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

/** Draws edits the screen does not show yet. `root` contains the `ScreenBoundary`. */
export function useOverlay(
  edit: EditSession,
  root: RefObject<HTMLElement | null>,
  screen: ScreenModule,
) {
  const { overlay } = useEditState(edit);
  useLayoutEffect(
    () => (root.current ? applyOverlay(root.current, overlay) : undefined),
    [overlay, root, screen],
  );
}

type Props = {
  edit: EditSession;
  screen: ScreenModule;
  /** Called with the version that is on the screen, which is not `screen` if that throws. */
  onShow?: (screen: ScreenModule) => void;
};
type State = { screen: ScreenModule; failed: boolean };

/** Renders the screen. If a new version throws, the last good one stays and the error is reported. */
export class ScreenBoundary extends Component<Props, State> {
  state: State = { screen: this.props.screen, failed: false };
  private good: ScreenModule | undefined;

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
    // It may also throw later, for example after a click. Then nothing good is left of it.
    if (this.good === screen) this.good = undefined;
    edit.renderFailed(screen.__nox.revision, error);
  }

  render() {
    const Screen = this.props.screen.default;
    if (!this.state.failed) return <Screen />;
    const { good } = this;
    if (!good || good === this.props.screen) return null;
    return (
      <Silent>
        <good.default />
      </Silent>
    );
  }

  private settled() {
    const { edit, screen, onShow } = this.props;
    if (this.state.failed) return;
    this.good = screen;
    edit.renderSucceeded(screen.__nox.revision);
    onShow?.(screen);
  }
}

class Silent extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
