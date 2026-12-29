// Written into the page of Studio and into its frames by `vite/boot.ts`. None of them may end up blank
// when the dev server goes away, so this is no module. It has to work when nothing else arrives.
((/** @type {"page" | "frame"} */ kind, /** @type {string} */ server) => {
  const TRIES = `nox-studio-tries-${kind}`;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** How often this window loaded in vain. A frame may have no storage. */
  const tries = (count) => {
    try {
      if (count === undefined) return Number(sessionStorage.getItem(TRIES));
      if (count) sessionStorage.setItem(TRIES, String(count));
      else sessionStorage.removeItem(TRIES);
    } catch {}
    return 0;
  };

  const say = (title, text) => {
    const boot = document.getElementById("boot");
    if (!boot) return;
    boot.toggleAttribute("data-failed", title === "Studio could not load");
    document.getElementById("boot-title").textContent = title;
    const p = document.getElementById("boot-text");
    p.className = "";
    p.textContent = text;
  };
  const sayWaiting = () => {
    let count = 0;
    try {
      const unsent = sessionStorage.getItem("nox-studio-unsent");
      count = unsent ? JSON.parse(unsent).edits.length : 0;
    } catch {}
    const kept =
      count === 1
        ? " 1 change is not saved yet. This tab keeps it."
        : count
          ? ` ${count} changes are not saved yet. This tab keeps them.`
          : "";
    say(
      "Waiting for Studio…",
      `Nothing answers. This page loads by itself once Studio runs again.${kept}`,
    );
  };

  /** The whole answer, because a server can end in the middle of one. */
  const get = async (url, cache = "no-store") => {
    const answer = await fetch(url, {
      cache,
      signal: AbortSignal.timeout(60_000),
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    return { text, id: answer.headers.get("x-nox-studio") };
  };
  const modulesOf = (/** @type {string} */ html) =>
    [
      ...new DOMParser()
        .parseFromString(html, "text/html")
        .querySelectorAll('script[type="module"][src]'),
    ].map((script) => script.getAttribute("src"));
  /** Which server would deliver this document, with everything that it starts with. */
  const answering = async (needsEditServer, alone) => {
    let found;
    try {
      found = await get(kind === "frame" ? "/__nox/screen" : location.href);
      // Something else may use the port now.
      if (!found.id) return;
      if (alone) return found.id;
    } catch {
      return void (document.getElementById("boot") && sayWaiting());
    }
    try {
      const html =
        kind === "frame" ? document.documentElement.outerHTML : found.text;
      // From the cache if they are there and may be, because the document takes them from there too.
      const modules = ["/@vite/client", ...modulesOf(html)];
      await Promise.all(modules.map((url) => get(url, "default")));
      if (needsEditServer) {
        const { text } = await get("/__nox/edit-server");
        if (JSON.parse(text).status !== "running") return;
      }
      return found.id;
    } catch {
      say(
        "Studio could not load",
        "Look at the terminal that runs Studio. This page tries again by itself.",
      );
    }
  };

  /** How long a server has to answer before the document loads from it. */
  const settled = (/** @type {string} */ id) => {
    // Studio's page brings new frames along, so a frame only acts if that does not happen.
    if (id !== server) return kind === "frame" ? 5000 : 0;
    // A server that is about to end closes its sockets first, and still answers for a moment. And if
    // the same one was no help before, loading again and again would never end.
    return Math.min(3000 * 2 ** tries(), 30_000);
  };

  let returning = false;
  /** Loads the document again, but not before a server can deliver it. */
  const comeBack = async (needsEditServer) => {
    if (returning) return;
    returning = true;
    let last;
    let since = 0;
    const over = () => Date.now() - since >= settled(last);
    for (let n = 0; ; n++) {
      // The modules of a frame are only worth it if the page around it does not load again.
      const early = kind === "frame" && !(last && over());
      const id = await answering(needsEditServer, early);
      if (id !== last) since = Date.now();
      last = id;
      if (id && !early && over()) {
        // Another server means that the last one ended, which explains why a start failed.
        tries(id === server ? tries() + 1 : 0);
        return location.reload();
      }
      await wait(n < 20 ? 500 : 1000);
    }
  };

  /**
   * The server can end before Vite has opened its socket, and Vite does not try again. If the server
   * is still there, something on the way does not let any socket through, and loading is no help.
   */
  const connects = async (connected) => {
    for (;;) {
      await wait(2000);
      if (connected()) return;
      const now = await get("/__nox/screen").catch(() => undefined);
      if (connected()) return;
      if (now?.id !== server) return comeBack();
    }
  };

  /** How far the start is, for whoever has to find out why it does not go on. */
  const steps = [];
  const step = (/** @type {string} */ name) => {
    if (steps.some((s) => s.step === name)) return;
    steps.push({ step: name, at: Math.round(performance.now()) });
  };
  step("html");

  let leaving = false;
  addEventListener("beforeunload", () => (leaving = true));
  globalThis.__noxBoot = {
    /** The server that this document came from. */
    server,
    steps,
    step,
    /** Something that the document starts with did not arrive, or it threw. */
    failed(needsEditServer = false) {
      if (returning) return;
      if (kind === "page") sayWaiting();
      void comeBack(needsEditServer);
    },
    leaves: () => returning,
    started: () => void tries(0),
    /** Takes the connection over from Vite, whose client loads the page as soon as a socket opens. */
    follow(hot) {
      step("client");
      let connected = false;
      hot.on("vite:ws:connect", () => (connected = true));
      void connects(() => connected);
      hot.on("vite:ws:disconnect", () => {
        // The window may be going somewhere else, or have asked and stayed.
        setTimeout(comeBack, leaving ? 5000 : 0);
        // Vite waits for its listeners before it goes on, so it never does.
        return new Promise(() => {});
      });
    },
  };

  // Builds from fa6e3f2a to fbdd0b13 registered a service worker. No tag ever had it.
  if (kind === "page")
    void navigator.serviceWorker
      ?.getRegistrations()
      .then((all) =>
        all
          .filter((r) => r.active?.scriptURL.endsWith("/__nox/worker.js"))
          .forEach((r) => r.unregister()),
      )
      .catch(() => {});
})(__KIND__, __SERVER__);
