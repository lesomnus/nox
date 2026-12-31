// What Studio and the document with the screen tell each other. They have different origins, so
// this is all that crosses. Nothing sent to the frame is secret, since the screen's code can read
// it, and nothing from the frame is trusted, since that code can send it as well.
import type { Layer, NodeCommand } from "../../../../tooling/catalog";
import type { Dropped } from "../client/session";

/**
 * The host name that serves the screen, on the port of Studio. Browsers resolve every name below
 * `localhost` to this machine. It is another site than 127.0.0.1 and localhost, so the browser
 * keeps the screen away from the storage and the documents of Studio, in a process of its own.
 */
export const SCREEN_HOST = "screen.localhost";
export const screenOrigin = ({ port }: { port: string }) =>
  `http://${SCREEN_HOST}${port && `:${port}`}`;

/** Names the screen in the address of the document that runs it. */
export const SCREEN_QUERY = "nox-screen";
/** With the revision of the saved file, for a frame that shows it below a draft. */
export const SAVED_QUERY = "nox-saved";
export const addressFor = (path: string, saved?: string) =>
  `/?${SCREEN_QUERY}=${encodeURIComponent(path)}${saved ? `&${SAVED_QUERY}=${encodeURIComponent(saved)}` : ""}`;

/** Modules with this name and the path of a screen load that screen. See `vite/screen-module.ts`. */
export const SCREEN_MODULE = "@nox-studio/open/";
/** What Vite says to a frame about an import that leads nowhere. */
export const IMPORT_EVENT = "nox:import";

export type Box = { x: number; y: number; width: number; height: number };
type Sides<T> = { top: T; right: T; bottom: T; left: T };

/** What the inspector shows of a layer where the file says nothing. All of it is computed CSS. */
export type Paint = {
  background: string;
  color: string;
  borderWidth: string;
  borderStyle: string;
  borderColor: string;
  /** Clockwise from the top left corner. */
  radius: readonly string[];
  shadow: string;
  opacity: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  textAlign: string;
  /** How it takes part in the layout, by the names that a `style` has. */
  layout: Readonly<Record<string, string>>;
  /** What rules give it under a condition only, the one that counts most last. */
  conditional?: readonly Conditional[];
};
/** When a rule of a style sheet applies. */
export type Condition =
  /** The width of the page, or of a container around the element. */
  | {
      is: "width";
      than: "<" | "<=" | ">" | ">=";
      width: number;
      of?: "container";
    }
  | { is: "state"; name: string; not?: true }
  | { is: "theme"; name: "dark" | "light" }
  | { is: "print" }
  /** A query that only the browser understands. */
  | { is: "query"; text: string; of?: "container" };
/** What one rule says about an element, all of its conditions together. */
export type Conditional = {
  /** The class of the element that the rule is about, or else its selector. */
  by: string;
  isClass?: true;
  /** The file that the rule is from, as Vite calls it. */
  sheet?: string;
  when: readonly Condition[];
  /** What it comes to, by the names that a `style` has. */
  styles: Readonly<Record<string, string>>;
  /** Those of them that lose against the `style` or a property of the element. */
  beaten?: readonly string[];
  /** The condition holds now. */
  applies?: true;
};
/** A rule that decides now about some styles of an element, unless its own `style` says them. */
export type Deciding = {
  selector: string;
  /** The media queries around it. */
  media: readonly string[];
  /** Which one it is of those with the same selector in the same queries. */
  nth: number;
  /** The file that the rule is from, as Vite calls it. */
  sheet?: string;
  /** By the names that a `style` has, and only lengths and colors of one side each. */
  styles: readonly string[];
  /** Those of them that win over the `style` as well. */
  important?: readonly string[];
  /** It weighs at least as much as a rule for a single class. */
  strong?: true;
};
/** The computed styles Studio reads, with lengths in pixels. */
export type Look = {
  display: string;
  position: string;
  clips: boolean;
  direction: string;
  border: Sides<number>;
  padding: Sides<number>;
  columnGap: number;
  rowGap: number;
  columns: string;
  rows: string;
  /** What the text editor needs to look the same. Only for elements with text. */
  text?: {
    font: string;
    letterSpacing: string;
    lineHeight: string;
    textAlign: string;
    color: string;
  };
  /** Only for layers. */
  paint?: Paint;
};
/** One element. `parent` and `look` are places in the lists of the page. */
export type Measured = {
  parent: number;
  id?: string;
  /** Stands for a component of the app, around the elements it begins with. */
  instance?: true;
  look: number;
  /** The text nodes directly inside it. */
  texts?: string[];
  /** How many of the `texts` have a box of their own, because the element has more children. */
  spots?: number;
  empty?: boolean;
};
/** The elements in a document, apart from where they are. A drag rarely changes it. */
export type Page = {
  /** Parents come before their children, and later elements paint above earlier ones. */
  nodes: Measured[];
  looks: Look[];
};
/** Everything Studio knows about the document in a frame at one moment. */
export type Snapshot = {
  /** Tells pages apart. Two snapshots with the same number have the same elements. */
  serial: number;
  /** The screen that is shown, by its path in the workspace. */
  file: string;
  /** The `key` of the component that is shown by itself, instead of the screen. */
  component?: string;
  /** The export that the setup of the app shows for the file. */
  shows?: string;
  /** Where in the app the screen is. */
  place?: { path: string; route?: string };
  /** The setup can show it with what the app has around its pages. */
  hasShell?: boolean;
  /** The version of the screen that is shown. Empty before any version was loaded. */
  revision: string;
  /** The version rendered without an error. */
  rendered: boolean;
  page: Page;
  /** The bounds of each element of the page and then of each of the `spots`: x, y, width, height. */
  boxes: Float64Array;
  /** The height of the page without what is fixed to the viewport. */
  content: number;
  viewport: number;
  /** How wide the page is, which media queries are about. */
  width: number;
  /** Something is fixed to the viewport, such as a dialog. */
  covered: boolean;
  scroll: { y: number; max: number };
  /** Where the carried elements will be when they are let go. */
  slot?: Box;
  /** Values of the theme tokens, by their CSS. */
  tokens: Record<string, string>;
};

/** What a frame sends. Without a page, that is the one it sent last. */
export type SentSnapshot = Omit<Snapshot, "page"> & { page?: Page };

/** Components whose children are hidden until something opens them. */
export const closable: readonly string[] = [
  "Dialog",
  "Drawer",
  "CommentThread",
  "CommentActions",
];
/** Whether the source shows them anyway. Keeping it open would then keep it from being closed. */
export const isExpanded = ({ fields }: Pick<Layer, "fields">) =>
  fields.some((f) => f.name === "expanded" && f.value === true);
/** The same with those that open a menu of their own. */
export const openable: readonly string[] = [
  ...closable,
  "ValueMenu",
  "DatePicker",
  "ReactionPicker",
];

/** `of` is a class that says the same, so nothing is drawn once the page has the CSS for it. */
export type Drawn = NodeCommand & { of?: string };
/** What to show on top of one version of the screen. Node IDs belong to that version. */
export type Plan = {
  revision: string;
  commands: Drawn[];
  /** Elements that follow the pointer, and where their top-left corners belong. */
  carried?: {
    ids: string[];
    instance: number;
    to: { x: number; y: number }[];
    /** This version has them in a container that they left again, so they take no space there. */
    strays?: boolean;
  };
  /** Dialogs, drawers and menus that are open whatever the app says. */
  opened: string[];
  /** Layers that somebody hid while designing. */
  hidden: string[];
};
/** A component that is shown by itself. */
export type Alone = {
  /** Its name in the source, if it has one. Without, it is what the file shows. */
  name?: string;
  /** Tells openings apart. Each can come from another use of the component. */
  key: string;
  /** What it gets if nothing else is known. See `unpack`. */
  sample: Readonly<Record<string, unknown>>;
  /** The use of it on the canvas before, whose properties it goes on with. */
  from?: { id: string; instance: number; revision: string };
  /** It is what the file shows as a screen, so the examples in the setup are for it. */
  whole?: boolean;
  /** The page that it was opened from, whose data can depend on the address. */
  place?: { path: string; route: string };
};
export type FrameState = {
  /** The screen, by its path in the workspace. Another one is loaded into the same document. */
  file: string;
  component?: Alone;
  theme: "light" | "dark";
  /** Somebody chose the theme for the screen, so that the page of the app has no say in it. */
  themed: boolean;
  design: boolean;
  /** Clicks reach the app while designing. */
  passing: boolean;
  /**
   * The version on the canvas and those that can follow it. The frame can show a new version
   * before Studio hears of it, and then it must not draw anything twice.
   */
  plans: Plan[];
  /** Drags that were cancelled. A draft of one can still come, and is not shown. */
  dropped: Dropped[];
  /** Values for the properties of the screen, besides those of the setup. */
  props?: Readonly<Record<string, unknown>>;
  /** Functions that the screen needs. They do nothing, unless the setup has something better. */
  handlers?: readonly string[];
  /** The name of the preview state that they come from. */
  situation?: string;
  /** Where in the app the screen is, if somebody said so. */
  address?: string;
  /** With what the app has around its pages, if the setup tells about it. */
  shell?: boolean;
  /** The devices that the project lets screens use. */
  devices?: readonly string[];
};

/** A property to try out, to see how far the element grows. */
export type Trial = {
  id: string;
  instance: number;
  values: Record<string, number>;
};
/**
 * A position of a drag. The frame draws it on the elements themselves and measures only what
 * Studio shows, without a version of the screen in between.
 */
export type Live = {
  /** What changed in the plans of the last state. */
  plans: Omit<Plan, "opened" | "hidden">[];
  /** The page that the places in `watch` belong to, by its serial number. */
  serial: number;
  /** The elements that Studio draws something on, by their places in the page. */
  watch: number[];
  /** Somebody types a value instead of dragging it, which pauses for longer. */
  typed?: boolean;
};
/** What came of it. */
export type Moved = {
  serial: number;
  /** The bounds of the watched elements, unless the page is another one. */
  boxes?: Float64Array;
  /** The looks that the drag changes, by the places in the page. */
  looks?: [at: number, look: Look][];
  slot?: Box;
  content?: number;
};
export type ToFrame =
  | { type: "state"; state: FrameState }
  /** Answered with `moved`, so that no more is sent than the frame can draw. */
  | { type: "live"; live: Live }
  /** Asks for a snapshot that includes everything sent before. */
  | { type: "measure"; key: number; trials: Trial[] }
  /** Renders the version once more. */
  | { type: "retry" }
  /** Goes on in a new document. */
  | { type: "reload" }
  | { type: "scroll"; by: number }
  /**
   * Asks for a picture of the page, or of one element, once the page is as wide as that and rests.
   * It names which of the `classes` elements have without a rule for them.
   */
  | {
      type: "capture";
      key: number;
      width: number;
      node?: string;
      classes?: string[];
      /** Layers to keep open until the picture is taken. */
      open?: string[];
      /** Only what the page finds wrong with its layout, and no picture. */
      layout?: boolean;
      /** Only which of the `classes` no style sheet has a rule for, and what decides about `node`. */
      rules?: boolean;
      /** Which of the elements of `node` that is about. */
      instance?: number;
    };

/** Layers with a problem that the page can find by itself. */
export type LayoutProblems = {
  /** They go on past the right edge of the frame, where they are cut off. */
  past?: string[];
  /** They go on past the bottom of a page that does not scroll. */
  bottom?: string[];
  /** A word goes on in the next line. */
  broken?: string[];
  /** They are larger than the room in the layer around them. */
  over?: string[];
  /** By the name of the layer. Only Studio needs this. */
  where?: Record<string, ProblemPlace>;
  /** Whether the page has a main heading, wherever that comes from. */
  heading?: boolean;
};
export type ProblemPlace = {
  /** Which elements of the layer have it, counted from 0. */
  copies: number[];
  /** The one that breaks. */
  word?: string;
};
/** A PNG file in base64, with its size in pixels. */
export type Captured = LayoutProblems & {
  data: string;
  width: number;
  height: number;
  /** The page goes on below the picture. */
  cut: boolean;
  /** Classes in the picture without a rule. */
  unstyled?: string[];
};

type Modifiers = {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
};
/** Positions are those inside the frame. */
export type Input = Modifiers &
  (
    | {
        kind:
          | "pointerdown"
          | "pointermove"
          | "pointerup"
          | "pointercancel"
          | "pointerleave";
        x: number;
        y: number;
        button: number;
        buttons: number;
        pointerId: number;
        pointerType: string;
      }
    | {
        kind: "wheel";
        x: number;
        y: number;
        deltaX: number;
        deltaY: number;
        deltaMode: number;
      }
    | {
        kind: "keydown" | "keyup";
        key: string;
        code: string;
        repeat: boolean;
      }
  );
export type FromFrame =
  /** A document of Studio starts to load in the frame. */
  | { type: "document" }
  | { type: "ready" }
  | { type: "snapshot"; snapshot: SentSnapshot }
  | { type: "moved"; moved: Moved }
  | {
      type: "measured";
      key: number;
      snapshot: SentSnapshot;
      trials: (Box | null)[];
    }
  /** The page may change again. What the picture shows is settled. */
  | { type: "copied"; key: number }
  /** The picture, with the version it shows, or why there is none. */
  | {
      type: "captured";
      key: number;
      revision: string;
      picture?: Captured;
      /** In place of a picture, if only that was asked for. */
      layout?: LayoutProblems;
      /** The same for `rules`. */
      unstyled?: string[];
      deciding?: Deciding[];
      problem?: string;
    }
  /** The revision is empty if no version could be loaded. */
  | {
      type: "failed";
      revision: string;
      message: string;
      /** Which properties the screen got, unless the setup renders it. */
      given?: string[];
    }
  | { type: "input"; input: Input }
  /** Whether the keyboard is with the page, and whether it is in a field with text. */
  | { type: "focus"; held: boolean; typing: boolean }
  /** The window lost the focus. */
  | { type: "blur" }
  /** The app wanted to go somewhere, which would have ended the preview. */
  | { type: "navigate"; url: string; newTab: boolean }
  /** The network policy held something back. */
  | { type: "blocked"; url: string; directive: string };
/** Tells the messages apart from those the app sends to its parent. */
export type Envelope<T> = { nox: T };
