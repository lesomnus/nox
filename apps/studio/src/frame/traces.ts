import { isOfApp, leavesTraces } from "../client/fresh";

/** Names of the frame itself, of React and of Vite. */
const OWN =
  /^(\d+$|__nox|__react|__REACT|\$Refresh|__register|__vite|__getReact)/;
/** The theme is for all screens. How much Nox draws depends on the machine, and it says so late. */
const SHARED = /^data-((ui-)?theme|nox-effects)$/;

/** What a page has beside its screen. A component can add to it and forget to take that back. */
function around() {
  const { documentElement, body, head } = document;
  const own = new Set(
    Object.getOwnPropertyNames(window).filter((name) => !OWN.test(name)),
  );
  const attributes = [documentElement, body].map((node) =>
    [...node.attributes]
      // An element that had a style keeps an empty attribute.
      .filter(({ name, value }) => !SHARED.test(name) && value !== "")
      // The theme that somebody chose stays from screen to screen.
      .map(({ name, value }) =>
        name === "style"
          ? value.replace(/(^|; ?)color-scheme:[^;]*(?=;|$)/, "")
          : `${name}=${value}`,
      )
      .sort()
      .join("\n"),
  );
  const added = [...head.children].filter(
    (node) =>
      !(
        node instanceof HTMLElement &&
        ("viteDevId" in node.dataset || "noxOverlay" in node.dataset)
      ),
  ).length;
  const rest = [
    document.title,
    ...attributes,
    added,
    body.children.length,
    document.adoptedStyleSheets.length,
  ];
  return { own, rest: rest.join("\n\n") };
}

/**
 * Tells whether this document can go on with another screen. If the ones before left something
 * behind, that would look different than in a new document.
 */
export class Traces {
  private start: ReturnType<typeof around> | undefined;
  /** The screens that ran here. */
  private ran = new Set<string>();
  private found = false;
  private asked: Promise<void> | undefined;
  private timer = 0;

  /** Call it before the first screen runs. */
  begin() {
    this.start ??= around();
  }
  /** A screen runs, or a module of it changed. Asks about it once nothing else is going on. */
  runs(path: string) {
    this.ran.add(path);
    this.asked = undefined;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      // The dev server knows it then when somebody opens another one.
      void isOfApp(path);
      void this.ask();
    }, IDLE_MS);
  }
  private ask() {
    clearTimeout(this.timer);
    return (this.asked ??= Promise.all([...this.ran].map(leavesTraces)).then(
      (answers) => {
        this.found ||= answers.includes(true);
      },
    ));
  }
  /**
   * Whether the app itself goes from the screens so far to this one without a new document. What
   * they keep is there in the app too, and a server that runs in the page goes on.
   */
  async goesOn(path: string) {
    // The first one needs no answer, and it takes a while in a large app.
    if (!this.ran.size) return false;
    const answers = await Promise.all([...this.ran, path].map(isOfApp));
    return answers.every(Boolean);
  }
  /** Whether the modules of the screens so far can have left something. */
  async ofModules() {
    if (!this.found && this.ran.size) await this.ask();
    return this.found;
  }
  /** Whether something is on the page now, after its screen is gone. */
  onPage() {
    const { start } = this;
    const now = around();
    return (
      !!start &&
      (start.rest !== now.rest || [...now.own].some((n) => !start.own.has(n)))
    );
  }
}
/** Long enough that it does not compete with an edit or a start. */
const IDLE_MS = 1500;
