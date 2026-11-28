// Pageturn service worker: keeps the app shell available offline.
// Audio for downloaded chapters lives in the "ab-audio-v1" cache, and the pages of downloaded
// books in "ab-pages-v1" (both written by the page, see lib/offline/books.ts). Neither is
// cleared when the app updates; only old copies of the shell are.
const SHELL = "ab-shell-v4";
const COVERS = "ab-covers-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png"])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ab-shell-") && k !== SHELL).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

/** The saved copy of a page: exact address first, then the same page without its ?query. */
async function savedPage(req) {
  return (await caches.match(req)) || (await caches.match(new URL(req.url).pathname)) || (await caches.match(req, { ignoreSearch: true }));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cover photos: each address names one photo for good (?v=file), so keep it once fetched.
  if (/^\/api\/books\/[^/]+\/cover$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(COVERS).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }
  if (url.pathname.startsWith("/api/")) return;

  // Opening the app (the start page): show the copy saved last time at once, so there's no blank
  // white page while the server wakes up, and save today's copy behind it (the page then fetches
  // fresh shelf data itself; see app-shell.tsx).
  if (req.mode === "navigate" && url.pathname === "/" && !url.search) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL);
        const network = fetch(req).then((res) => {
          if (res.ok && !res.redirected) cache.put(req, res.clone());
          return res;
        });
        const hit = await cache.match(req);
        if (hit) {
          event.waitUntil(network.catch(() => {}));
          return hit;
        }
        return network.catch(async () => (await savedPage(req)) || Response.error());
      })(),
    );
    return;
  }

  // Pages: network first, fall back to the last copy we saw (or the one saved with a download).
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // A redirect (to the login page) or an error isn't this page: don't keep it under its address.
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await savedPage(req)) || (await caches.match("/")) || Response.error()),
    );
    return;
  }

  // Build assets and icons: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "Pageturn", {
      body: data.body || "Time for today's listening.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  // Bring the open app forward on that page rather than opening a second copy.
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = wins.find((w) => "focus" in w);
      if (!win) return self.clients.openWindow(url);
      await win.focus();
      if (new URL(win.url).pathname !== url && "navigate" in win) await win.navigate(url).catch(() => {});
    })(),
  );
});
