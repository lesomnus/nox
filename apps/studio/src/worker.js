// The service worker of Studio's page. It only looks at requests for the page itself, and keeps
// nothing: if no server answers, the window gets a page that waits for one. See `vite/boot.ts`.
const WAITING = __WAITING__;
const waiting = () =>
  new Response(WAITING, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });

addEventListener("install", (event) => {
  // Everything else goes to the network without starting this.
  event.addRoutes?.({
    condition: { not: { requestMode: "navigate" } },
    source: "network",
  });
  skipWaiting();
});
addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode !== "navigate" || request.destination !== "document") return;
  event.respondWith(answer(request));
});

async function answer(request) {
  try {
    const response = await fetch(request);
    if (response.type === "opaqueredirect") return response;
    // Another program has the port now, and none of this is its business.
    if (!response.headers.has("x-nox-studio")) {
      void registration.unregister();
      return response;
    }
    // The server can end in the middle of its answer.
    const { status, statusText, headers } = response;
    const body = await response.arrayBuffer();
    return new Response(body, { status, statusText, headers });
  } catch {
    return waiting();
  }
}
