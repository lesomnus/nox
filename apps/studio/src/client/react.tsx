import {
  Component,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import type { Chat } from "./chat";
import type { StudioClient } from "./client";
import { applyOverlay, type StyleOf } from "./overlay";
import { evaluated, type RunningScreen, type ScreenHost } from "./screen";
import type { EditSession } from "./session";
import {
  ownsAddress,
  parentsNow,
  placeOf,
  routerHelper,
  setupOf,
  shellNow,
  withGiven,
  wrapper,
} from "./setup";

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
  /** Renders the screen again when it is another object. See `giveProps`. */
  props?: object;
  /** Another one starts the screen anew, because it may have kept what it got before. */
  situation?: string;
};
type State = { screen: RunningScreen; failed: boolean };

/** Tells about an error before the app's own boundaries, such as those of a router, hide it. */
class Watch extends Component<Watching & { children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    this.props.onLeave();
    return null;
  }
}

type Watching = {
  /** The screen is about to go away, but what it drew is still there. */
  onLeave: () => void;
  onError: (error: unknown) => void;
};
type Prepared = Watching & { screen: RunningScreen };
/** The screen inside what the app sets up around it. */
function Prepared({ screen, ...watching }: Prepared) {
  const { component: Screen, model } = screen;
  const Wrapper = wrapper();
  const own = setupOf(model.file);
  const Render = own?.render;
  // The router of the app reads the address when it starts, and then has it for itself.
  const [place] = useState(() => {
    const place = placeOf(model.file);
    const { pathname, search, hash } = location;
    if (ownsAddress() && pathname + search + hash !== place.path)
      history.replaceState(null, "", place.path);
    return place;
  });
  const Shell = shellNow();
  const screenOnly = (
    <Watch {...watching}>
      {Render ? (
        <Render Screen={withGiven(Screen)} props={own?.props ?? {}} />
      ) : (
        <Screen {...own?.props} />
      )}
    </Watch>
  );
  const { Parents, WithOutlet } = routerHelper() ?? {};
  const [parents] = useState(() => parentsNow(model.file));
  const page = Parents ? (
    <Parents parents={parents}>{screenOnly}</Parents>
  ) : (
    screenOnly
  );
  const around = Shell && <Shell place={place}>{page}</Shell>;
  const shown =
    around && WithOutlet ? (
      <WithOutlet outlet={page}>{around}</WithOutlet>
    ) : (
      (around ?? page)
    );
  return Wrapper ? <Wrapper place={place}>{shown}</Wrapper> : shown;
}

/**
 * Renders the screen. If a version throws, what the last good one looked like stays, and the error
 * is reported. A new `screen` object tries again.
 */
export class ScreenBoundary extends Component<Props, State> {
  state: State = { screen: this.props.screen, failed: false };
  private last: string | undefined;
  /** The screen that threw inside a boundary of the app. */
  private broken: RunningScreen | undefined;
  private running:
    | { of: ComponentType; props: unknown; element: ReactElement }
    | undefined;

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
    this.report(error);
  }

  private keep = () => {
    this.last ??= this.props.root.current?.innerHTML ?? "";
  };

  private fail = (error: unknown) => {
    this.broken = this.props.screen;
    this.setState({ failed: true });
    this.report(error);
  };

  private report(error: unknown) {
    const { edit, screen } = this.props;
    // React may try a version before `screen` names it.
    const { revision } = evaluated()?.model ?? screen.model;
    edit.renderFailed(revision, error);
  }

  render() {
    const { screen } = this.props;
    if (!this.state.failed) {
      // React has rendered a new version of the same component when `screen` names it. The same
      // element keeps it from doing all of that again.
      const { props, situation } = this.props;
      if (
        this.running?.of !== screen.component ||
        this.running.props !== props ||
        this.running.element.key !== (situation ?? null)
      )
        this.running = {
          of: screen.component,
          props,
          element: (
            <Prepared
              key={this.props.situation}
              screen={screen}
              onLeave={this.keep}
              onError={this.fail}
            />
          ),
        };
      return this.running.element;
    }
    this.running = undefined;
    // React has replaced the old component already, but not yet what it drew.
    this.keep();
    return (
      <div
        style={{ display: "contents" }}
        dangerouslySetInnerHTML={{ __html: this.last! }}
      />
    );
  }

  private settled() {
    const { edit, screen, onShow } = this.props;
    if (this.state.failed || this.broken === screen) return;
    this.last = undefined;
    if (!screen.outdated?.()) edit.renderSucceeded(screen.model.revision);
    onShow?.(screen);
  }
}
